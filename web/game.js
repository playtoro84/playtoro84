/* Pixel Rows — righe che salgono dal basso.
   Un pezzo = da 1 a 4 blocchi dello stesso colore.
   Ogni mossa: sposti un pezzo nella sua riga, il pezzo che resta sul vuoto
   casca giu', poi entra una riga intera dal basso e spinge la pila in alto.
   Riga piena = scoppia. Soffitto = game over. */
(function () {
  'use strict';

  var COLS = 8;
  var ROWS = 12;
  var GAP = 5;
  var MAX_PIECE = 4;          // un pezzo non supera mai 4 blocchi
  var STORE_KEY = 'pixelrows.v1';
  var GAME_KEY = 'pixelrows.game.v1';

  // livelli a SOGLIE DI PUNTI (1200, 2800, 4800, 7200, 10000, poi sempre piu'
  // in la'). Le righe si stringono solo fino al livello 6: oltre il sesto il
  // livello continua a salire e ogni livello regala un bonus, la difficolta'
  // no. Chi gioca bene sale prima, non dopo un numero fisso di turni.
  var RAMP = { maxLv: 6, hardStep: 0.07, hardCap: 0.62, first: 1200, stepUp: 400 };

  // ogni 1000 punti arriva un BLOCCO SCINTILLA: uno solo, dorato e luccicante;
  // quando la sua riga si chiude esplode come una bomba (vedi sparkBlast)
  var SPARK_EVERY = 1000;

  // tempi delle animazioni (ms): lenti abbastanza da vedere ogni passaggio
  var T = {
    slide: 220,      // il pezzo si incastra nella colonna scelta
    land: 160,       // pausa: vedi il pezzo fermo nella riga
    fallMin: 170,    // caduta di una riga
    fallStep: 70,    // in piu' per ogni riga di caduta
    fallMax: 520,
    close: 380,      // riga piena evidenziata prima di scoppiare
    burst: 480,      // scoppio
    ripple: 14,      // onda da una cella all'altra dentro la riga
    rowNear: 70,     // righe attaccate: esplodono quasi insieme
    rowFar: 230,     // righe staccate: una dopo l'altra, in sequenza
    rise: 520        // la pila sale e entra la riga nuova
  };

  // un pezzo di un solo blocco serve (e' l'unico che riempie un buco largo
  // uno), ma deve restare raro: al massimo uno per riga, e non in tutte
  var SINGLE_CHANCE = 0.35;   // un pezzo da 1 staccato da un gruppo piu' lungo
  var ONE_HOLE_CHANCE = 0.3;  // una riga con un buco largo un solo blocco

  // colori pieni, senza lucido, ben distinti sul legno chiaro
  var COLORS = [
    '#58b947', // verde
    '#f4b41a', // giallo
    '#2baecb', // azzurro
    '#e8452f', // rosso
    '#3f63d8', // blu
    '#8f4fd1', // viola
    '#f2811d', // arancione
    '#e05590'  // rosa
  ];

  // livelli: quanti buchi arrivano, quanti blocchi duri, quanti colori
  var DIFFS = [
    { label: 'FACILE', gaps: [4, 5], hard: 0.05, colors: 6 },
    { label: 'NORMALE', gaps: [3, 4], hard: 0.18, colors: 8 },
    { label: 'DIFFICILE', gaps: [2, 3], hard: 0.35, colors: 8 }
  ];

  /* tre modi di giocare, con lo stesso gioco:
     CLASSICA   = si va avanti finche' la pila non tocca il soffitto
     ATTACCO    = due minuti di orologio, conta solo il punteggio
     SFIDA      = la sfida del giorno: un tentativo, un obiettivo, un bonus
                  che resta nel portachiavi e si usa nelle partite dopo */
  var MODES = {
    classic: { label: 'CLASSICA', time: 0 },
    attack: { label: 'ATTACCO 2:00', time: 120000 },
    daily: { label: 'SFIDA DEL GIORNO', time: 120000 },
    slide: { label: 'SCIVOLAMENTO', time: 0 }
  };

  // bonus che si possono tenere da parte: si accumulano partita dopo partita
  var MAX_POWER = 9;

  // in ATTACCO il tempo si guadagna chiudendo righe. Una chiusura costa circa
  // due secondi di gioco (risalita + scoppio + movimento), quindi la prima
  // riga ne restituisce 2 (chiudere non e' mai una perdita) e ogni riga in
  // piu' nello stesso scoppio ne aggiunge 3: 2, 5, 8, 11, 14.
  var TIME_BONUS = [0, 2, 5, 8, 11, 14];
  var TIME_MAX = 599;   // il cronometro si ferma a 9:59

  var APP_VER = (function () {
    var m = document.querySelector('meta[name="app-version"]');
    return m && m.content && m.content !== 'dev' ? m.content : 'dev';
  })();

  var LINE_SCORE = [0, 100, 250, 500, 800, 1200];
  // bonus che si guadagnano a ogni livello
  var PW_LABEL = {
    hammer: 'MARTELLO', rocket: 'RAZZO', hand: 'MANO', hold: 'PAUSA RIGHE'
  };
  var PW_KEYS = ['hammer', 'rocket', 'hand', 'hold'];

  // blocchi speciali che arrivano dentro le righe nuove (uno ogni tanto,
  // meta' e meta'):
  // JOLLY = arcobaleno, si trascina sopra gli altri e riempie un buco
  //         qualsiasi della sua riga;
  // ROAM  = bussola, quattro direzioni solo nel vuoto, poi cade come gli altri
  //         ma solo attraverso il vuoto: non passa sopra gli altri blocchi
  var SPECIAL_CHANCE = 0.26;
  var SPECIAL_KINDS = ['jolly', 'roam'];

  // PAUSA RIGHE: per quanti turni la pila non sale
  var HOLD_TURNS = 3;

  // tavola svuotata per intero: bonus fisso
  var PERFECT_SCORE = 500;
  var PERFECT_TIME = 5;      // secondi in ATTACCO

  // ATTACCO e sfida del giorno vanno a tempo (stesse regole, orologio);
  // CLASSICA finisce quando la pila tocca il soffitto
  function timedMode() { return S.mode === 'attack' || S.mode === 'daily'; }
  function recKey() {
    if (S.mode === 'classic') return 'best';
    if (S.mode === 'daily') return 'bestDaily';
    if (S.mode === 'slide') return 'bestSlide';
    return 'bestAttack';
  }

  // la sfida del giorno: obiettivo e premio cambiano con la data locale.
  // Un tentativo al giorno, e il bonus vinto si somma a quelli che hai gia'.
  function dayIndex() {
    var d = new Date();
    return Math.floor((d - new Date(d.getFullYear(), 0, 1)) / 86400000);
  }
  function dateKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function dailyCfg() {
    var k = dayIndex();
    return { target: 900 + (k % 5) * 100, reward: k % 2 ? 'rocket' : 'hammer' };
  }
  function clampPower(n) { return Math.max(0, Math.min(MAX_POWER, n | 0)); }
  function randomPW() { return PW_KEYS[(Math.random() * PW_KEYS.length) | 0]; }

  /* ---------------- medaglie ---------------- */
  // traguardi permanenti: restano anche azzerando i record. ognuno ha un
  // contatore (p) e una soglia (g)
  var MEDAL_DEFS = [
    { id: 'first', t: 'PRIMA PARTITA', d: 'gioca la prima partita', p: function () { return S.tot.games; }, g: 1 },
    { id: 'ten', t: 'DIECI VOLTE', d: 'gioca 10 partite', p: function () { return S.tot.games; }, g: 10 },
    { id: 'fifty', t: 'ABITUATO', d: 'gioca 50 partite', p: function () { return S.tot.games; }, g: 50 },
    { id: 'score5', t: 'CINQUE ZERI', d: '5.000 punti in CLASSICA', p: function () { return S.best; }, g: 5000 },
    { id: 'score10', t: 'DIECI ZERI', d: '10.000 punti in CLASSICA', p: function () { return S.best; }, g: 10000 },
    { id: 'attack3', t: 'CRONOMETRATO', d: '3.000 punti in ATTACCO', p: function () { return S.bestAttack; }, g: 3000 },
    { id: 'daily1', t: 'SFIDA VINTA', d: 'vinci una sfida del giorno', p: function () { return S.tot.dailyWon; }, g: 1 },
    { id: 'daily5', t: 'SFIDANTE', d: 'vinci 5 sfide del giorno', p: function () { return S.tot.dailyWon; }, g: 5 },
    { id: 'streak7', t: 'SETTE GIORNI', d: 'gioca 7 giorni di fila', p: function () { return S.streak.days; }, g: 7 },
    { id: 'rows100', t: 'CENTO RIGHE', d: 'chiudi 100 righe in totale', p: function () { return S.tot.rows; }, g: 100 },
    { id: 'rows500', t: 'CINQUECENTO', d: 'chiudi 500 righe in totale', p: function () { return S.tot.rows; }, g: 500 },
    { id: 'combo3', t: 'COMBO x3', d: 'arriva a combo x3', p: function () { return S.tot.combo; }, g: 3 },
    { id: 'combo4', t: 'COMBO x4', d: 'arriva a combo x4', p: function () { return S.tot.combo; }, g: 4 },
    { id: 'multi5', t: 'CINQUE INSIEME', d: 'chiudi 5 righe insieme', p: function () { return S.tot.multi; }, g: 5 },
    { id: 'spark50', t: 'CINQUANTA BOTTI', d: 'fai esplodere 50 scintille', p: function () { return S.tot.sparks; }, g: 50 },
    { id: 'spark200', t: 'DUECENTO BOTTI', d: 'fai esplodere 200 scintille', p: function () { return S.tot.sparks; }, g: 200 },
    { id: 'level10', t: 'LIVELLO 10', d: 'arriva al livello 10', p: function () { return S.tot.bestLevel; }, g: 10 },
    { id: 'perfect1', t: 'TAVOLA PULITA', d: 'svuota la tavola una volta', p: function () { return S.tot.perfect; }, g: 1 },
    { id: 'perfect10', t: 'SPAZZINO', d: 'svuota la tavola 10 volte', p: function () { return S.tot.perfect; }, g: 10 },
    { id: 'powers25', t: 'MANO SVELTA', d: 'usa 25 bonus', p: function () { return S.tot.powers; }, g: 25 },
    { id: 'missions10', t: 'MISSIONARIO', d: 'completa 10 missioni del giorno', p: function () { return S.tot.missions; }, g: 10 },
    { id: 'modes3', t: 'TUTTE LE MODALITA', d: 'gioca classica, attacco e sfida', p: function () { return S.tot.modes && S.tot.modes.classic && S.tot.modes.attack && S.tot.modes.daily ? 1 : 0; }, g: 1 }
  ];

  function medalValue(m) {
    try { return m.p() || 0; } catch (e) { return 0; }
  }

  // medaglie nuove: si controllano dopo i momenti che contano (fine partita,
  // tavola pulita, missione completata)
  function checkMedals() {
    var unlocked = false;
    for (var i = 0; i < MEDAL_DEFS.length; i++) {
      var m = MEDAL_DEFS[i];
      if (S.medals.indexOf(m.id) !== -1) continue;
      if (medalValue(m) < m.g) continue;
      S.medals.push(m.id);
      unlocked = true;
      showToast('MEDAGLIA: ' + m.t);
    }
    if (unlocked) {
      saveStore();
      fx.banner('MEDAGLIA', S.medals.length + '/' + MEDAL_DEFS.length, '#f2c94c');
      sfxBonus();
    }
    return unlocked;
  }

  /* ---------------- serie di giorni ---------------- */
  function yesterdayKey() {
    var d = new Date();
    d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function streakCheck() {
    var t = dateKey();
    if (!S.streak.last) {
      S.streak = { last: t, days: 1 };
      saveStore();
      return true;
    }
    if (S.streak.last === t) return false;
    S.streak.days = S.streak.last === yesterdayKey() ? Math.max(1, S.streak.days + 1) : 1;
    S.streak.last = t;
    saveStore();
    return true;
  }
  function streakPrize() {
    var n = S.streak.days | 0;
    return n >= 7 ? 3 : n >= 3 ? 2 : 1;
  }

  /* tre MISSIONI al giorno: scelte con la data (mai le stesse tre per caso),
     restano uguali fino a mezzanotte e ognuna regala un bonus appena e' fatta.
     Si azzerano col giorno nuovo insieme alla sfida. */
  var MISSION_POOL = [
    { key: 'rows', txt: 'CHIUDI {n} RIGHE', goal: function (k) { return 8 + (k % 4) * 2; } },
    { key: 'combo', txt: 'FAI COMBO x{n}', goal: function (k) { return 3 + (k % 2); } },
    { key: 'points', txt: 'FAI {n} PUNTI IN UNA PARTITA', goal: function (k) { return 2000 + (k % 3) * 500; } },
    { key: 'spark', txt: 'ESPLODI {n} BLOCCHI SCINTILLA', goal: function (k) { return 2 + (k % 2); } },
    { key: 'multi', txt: 'CHIUDI {n} RIGHE INSIEME', goal: function (k) { return 2 + (k % 2); } }
  ];

  function missionsCfg() {
    var k = dayIndex(), out = [];
    for (var i = 0; i < 3; i++) {
      var m = MISSION_POOL[(k + i * 2) % MISSION_POOL.length];
      var g = m.goal(k);
      out.push({
        key: m.key,
        goal: g,
        label: m.txt.replace('{n}', g),
        reward: (k + i) % 2 ? 'rocket' : 'hammer'
      });
    }
    return out;
  }

  // giorno nuovo: le missioni ripartono da zero
  function missionsToday() {
    if (S.missions.date !== dateKey()) {
      S.missions = { date: dateKey(), done: [false, false, false], got: [0, 0, 0] };
      saveStore();
    }
  }

  // un traguardo raggiunto: il bonus entra subito nel portachiavi
  function missionHit(key, value, asMax) {
    missionsToday();
    var cfg = missionsCfg();
    for (var i = 0; i < 3; i++) {
      if (cfg[i].key !== key || S.missions.done[i]) continue;
      var got = asMax ? Math.max(S.missions.got[i], value) : S.missions.got[i] + value;
      S.missions.got[i] = Math.min(cfg[i].goal, got);
      if (S.missions.got[i] >= cfg[i].goal) {
        S.missions.done[i] = true;
        S.tot.missions = (S.tot.missions | 0) + 1;
        var lbl = awardBonus(cfg[i].reward);
        saveStore();
        checkMedals();
        showToast('MISSIONE: ' + (lbl ? '+1 ' + lbl : 'fatta, portachiavi pieno'));
      } else {
        saveStore();
      }
    }
  }

  function $(id) { return document.getElementById(id); }

  var boardEl = $('board');
  var gridEl = $('grid');
  var scoreEl = $('score');
  var bestEl = $('best');
  var levelEl = $('levelTag');
  var timerEl = $('timerTag');
  var comboEl = $('comboTag');
  var goalEl = $('goalTag');
  var holdEl = $('holdTag');
  var overlay = $('overlay');
  var sheet = $('sheet');
  var hintEl = $('hint');
  if (hintEl) hintEl.dataset.base = hintEl.textContent;
  var pauseBtn = $('btnPause');
  var toastEl = $('toast');
  var appEl = $('app');
  var powerEls = Array.prototype.slice.call(document.querySelectorAll('.pw'));

  var cells = [];
  for (var i = 0; i < ROWS * COLS; i++) {
    var cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.i = String(i);
    var cb = document.createElement('i');
    cb.className = 'cb';
    cell.appendChild(cb);
    gridEl.appendChild(cell);
    cells.push(cell);
  }

  /* altezza davvero visibile: in Safari, e ancora di piu' nei browser che si
     aprono dentro le app (Instagram, Facebook...), le barre in alto e in basso
     coprono il gioco e 100vh resta l'altezza massima. Prendendo l'altezza del
     visualViewport la tavola si stringe e la striscia dei bonus resta a
     schermo invece di finire tagliata. */
  // quando il gioco si apre dentro Instagram / Facebook / TikTok la loro
  // intestazione e la loro barra in basso stanno SOPRA la pagina (non fanno
  // parte della finestra): il gioco non puo' misurarle, ma sa che ci sono e
  // lascia lo spazio perche' la striscia dei bonus non finisca sotto.
  var IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Twitter|TikTok/i.test(navigator.userAgent || '');

  /* la tavola non prende piu' un'altezza indovinata: si MISURA lo spazio che
     resta davvero nella zona di gioco (meno HUD, bonus, riga di aiuto e
     margini) e le si da' esattamente quello. Cosi' su iPhone, dove Safari e i
     browser dentro le app si tengono 80-120 px in basso, l'ultima fila e la
     striscia dei bonus restano dentro lo schermo. */
  function fitLayout() {
    var root = document.documentElement.style;
    var vv = window.visualViewport;
    var vis = (vv && vv.height) || 0;
    var win = window.innerHeight || 0;
    var h = vis && win ? Math.min(vis, win) : (vis || win);
    if (h > 0) root.setProperty('--app-h', Math.round(h) + 'px');
    if (IN_APP) {
      root.setProperty('--iapp-top', '92px');
      root.setProperty('--iapp-bottom', '84px');
    }

    var app = $('app');
    var stage = $('stage');
    var powers = document.querySelector('.powers');
    if (!app || !stage || !powers || !boardEl) return;

    // spazio libero nella zona di gioco: la tavola deve starci con i bonus
    var free = stage.getBoundingClientRect().height - powers.getBoundingClientRect().height - 7;
    var maxW = app.clientWidth - 18;           // margini laterali di #app
    var w = Math.floor(Math.min((free * 2) / 3, maxW));
    if (w > 120) {
      // larghezza E altezza in pixel interi: con aspect-ratio iOS arrotonda
      // le righe e l'ultima resta tagliata fuori dalla cornice
      boardEl.style.width = w + 'px';
      boardEl.style.height = Math.round((w * 3) / 2) + 'px';
    } else {
      boardEl.style.width = '';
      boardEl.style.height = '';
    }
  }
  fitLayout();
  window.addEventListener('resize', fitLayout);
  window.addEventListener('orientationchange', fitLayout);
  window.addEventListener('load', fitLayout);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitLayout);

  var S = {
    bars: [],
    cellBar: new Int32Array(ROWS * COLS),
    cellColor: new Uint8Array(ROWS * COLS),
    cellId: new Int32Array(ROWS * COLS), // pezzo di appartenenza di ogni blocco
    nextId: 0,
    hp: new Uint8Array(ROWS * COLS),     // 2 = blocco duro (due colpi), 1 = normale
    spark: new Uint8Array(ROWS * COLS),  // 1 = blocco scintilla (esplode)
    jolly: new Uint8Array(ROWS * COLS),  // 1 = arcobaleno (passa sopra), 2 = bussola (4 direzioni, solo nel vuoto)
    nextSpark: SPARK_EVERY,              // punteggio del prossimo blocco scintilla
    pendingSpark: 0,                     // scintille guadagnate, in attesa di entrare
    mode: 'classic',            // 'classic', 'attack', 'daily' o 'slide'
    time: 0,                    // millisecondi che restano in ATTACCO
    level: 1,
    hasGame: false,
    score: 0,
    best: 0,
    bestAttack: 0,
    bestDaily: 0,
    bestSlide: 0,
    combo: 0,
    bestCombo: 0,               // combo piu' alta della partita in corso
    rows: 0,                    // righe chiuse nella partita in corso
    timeGained: 0,              // millisecondi regalati dai bonus tempo in ATTACCO
    beatRecord: false,          // questa partita ha gia' superato il record
    prevRecord: 0,              // il record com'era prima di essere superato
    powers: { hammer: 0, rocket: 0, hand: 0, hold: 0 }, // portachiavi: dura anche tra partite
    hold: 0,                    // turni in cui la pila non sale (PAUSA RIGHE)
    handAt: -1,                 // blocco scelto con la MANO, in attesa della casella
    daily: { date: '', played: false, won: false },
    missions: { date: '', done: [false, false, false], got: [0, 0, 0] },
    hist: [],                  // ultime 10 partite concluse
    tot: {                     // totali di sempre (servono anche alle medaglie)
      games: 0, rows: 0, score: 0, sparks: 0, combo: 0,
      perfect: 0, powers: 0, missions: 0, dailyWon: 0,
      bestLevel: 1, multi: 0, modes: {}
    },
    medals: [],                // id delle medaglie sbloccate
    streak: { last: '', days: 0 }, // giorni di fila in cui hai giocato
    maxRows: 0,                // righe chiuse insieme, massimo della partita
    sparksDone: 0,             // blocchi scintilla fatti esplodere in questa partita
    sparkTip: false,           // suggerimento "doppio tocco" gia' mostrato
    armed: null,
    sound: true,
    vol: 0.8,                 // volume degli effetti (0..1)
    music: true,              // musica generata (interruttore a parte dai suoni)
    mvol: 0.7,                // volume della musica (0..1)
    vibe: true,               // vibrazione quando esplode una riga
    over: false,
    busy: false,
    turn: 0,
    gen: 0
  };

  function idx(r, c) { return r * COLS + c; }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  /* ---------------- storage ---------------- */
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o && typeof o.best === 'number') S.best = o.best;
      if (o && typeof o.bestAttack === 'number') S.bestAttack = o.bestAttack;
      if (o && typeof o.bestDaily === 'number') S.bestDaily = o.bestDaily;
      if (o && typeof o.bestSlide === 'number') S.bestSlide = o.bestSlide;
      if (o && (o.mode === 'attack' || o.mode === 'classic' || o.mode === 'slide')) S.mode = o.mode;
      if (o && typeof o.sound === 'boolean') S.sound = o.sound;
      if (o && typeof o.vol === 'number') S.vol = Math.max(0, Math.min(1, o.vol));
      if (o && typeof o.mvol === 'number') S.mvol = Math.max(0, Math.min(1, o.mvol));
      if (o && typeof o.vibe === 'boolean') S.vibe = o.vibe;
      if (o && typeof o.sparkTip === 'boolean') S.sparkTip = o.sparkTip;
      if (o && o.bank) {
        for (var bk = 0; bk < PW_KEYS.length; bk++) {
          S.powers[PW_KEYS[bk]] = clampPower(o.bank[PW_KEYS[bk]] || 0);
        }
      }
      if (o && typeof o.music === 'boolean') S.music = o.music;
      if (o && Array.isArray(o.medals)) {
        S.medals = o.medals.filter(function (m) { return typeof m === 'string'; }).slice(0, 40);
      }
      if (o && o.streak) {
        S.streak = {
          last: String(o.streak.last || ''),
          days: Math.max(0, o.streak.days | 0)
        };
      }
      if (o && o.daily) {
        S.daily = { date: String(o.daily.date || ''), played: !!o.daily.played, won: !!o.daily.won };
      }
      if (o && o.missions && o.missions.date) {
        var mg = Array.isArray(o.missions.got) ? o.missions.got : [];
        var md = Array.isArray(o.missions.done) ? o.missions.done : [];
        S.missions = {
          date: String(o.missions.date || ''),
          done: [!!md[0], !!md[1], !!md[2]],
          got: [Math.max(0, mg[0] | 0), Math.max(0, mg[1] | 0), Math.max(0, mg[2] | 0)]
        };
      }
      if (o && Array.isArray(o.hist)) {
        S.hist = o.hist.filter(function (e) {
          return e && MODES[e.m] && typeof e.s === 'number';
        }).slice(0, 10);
      }
      if (o && o.tot) {
        S.tot = {
          games: Math.max(0, o.tot.games | 0),
          rows: Math.max(0, o.tot.rows | 0),
          score: Math.max(0, o.tot.score | 0),
          sparks: Math.max(0, o.tot.sparks | 0),
          combo: Math.max(0, o.tot.combo | 0),
          perfect: Math.max(0, o.tot.perfect | 0),
          powers: Math.max(0, o.tot.powers | 0),
          missions: Math.max(0, o.tot.missions | 0),
          dailyWon: Math.max(0, o.tot.dailyWon | 0),
          bestLevel: Math.max(1, o.tot.bestLevel | 0),
          multi: Math.max(0, o.tot.multi | 0),
          modes: (o.tot.modes && typeof o.tot.modes === 'object') ? o.tot.modes : {}
        };
      }
      // giorno nuovo: missioni e sfida ripartono
      missionsToday();
      if (S.daily.date !== dateKey()) {
        S.daily = { date: dateKey(), played: false, won: false };
        saveStore();
      }
    } catch (e) { /* ignora */ }
  }
  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        best: S.best,
        bestAttack: S.bestAttack,
        bestDaily: S.bestDaily,
        bestSlide: S.bestSlide,
        sound: S.sound,
        vol: S.vol,
        mvol: S.mvol,
        vibe: S.vibe,
        sparkTip: S.sparkTip,
        music: S.music,
        mode: S.mode === 'daily' ? 'attack' : S.mode,
        bank: bankOut(),
        medals: S.medals,
        streak: S.streak,
        daily: S.daily,
        missions: S.missions,
        hist: S.hist,
        tot: S.tot
      }));
    } catch (e) { /* ignora */ }
  }

  // il portachiavi in forma semplice, per il salvataggio
  function bankOut() {
    var out = {};
    for (var k = 0; k < PW_KEYS.length; k++) out[PW_KEYS[k]] = S.powers[PW_KEYS[k]] || 0;
    return out;
  }

  // partita in corso: si salva la tavola a ogni turno concluso, cosi' uscendo
  // e rientrando si riprende da dove si era (non si perde nulla)
  function saveGame() {
    if (!S.hasGame || S.over) return;
    try {
      localStorage.setItem(GAME_KEY, JSON.stringify({
        v: 7,
        cellColor: Array.prototype.slice.call(S.cellColor),
        cellId: Array.prototype.slice.call(S.cellId),
        hp: Array.prototype.slice.call(S.hp),
        spark: Array.prototype.slice.call(S.spark),
        jolly: Array.prototype.slice.call(S.jolly),
        hold: S.hold,
        maxRows: S.maxRows,
        nextSpark: S.nextSpark,
        pendingSpark: S.pendingSpark,
        nextId: S.nextId,
        score: S.score,
        best: S.best,
        bestDaily: S.bestDaily,
        bestSlide: S.bestSlide,
        combo: S.combo,
        bestCombo: S.bestCombo,
        rows: S.rows,
        sparksDone: S.sparksDone,
        timeGained: S.timeGained,
        beatRecord: S.beatRecord,
        prevRecord: S.prevRecord,
        powers: S.powers,
        turn: S.turn,
        level: S.level,
        mode: S.mode,
        time: Math.max(0, S.time | 0),
        bestAttack: S.bestAttack
      }));
    } catch (e) { /* ignora */ }
  }

  function clearGame() {
    try { localStorage.removeItem(GAME_KEY); } catch (e) { /* ignora */ }
  }

  function loadGame() {
    try {
      var raw = localStorage.getItem(GAME_KEY);
      if (!raw) return false;
      var o = JSON.parse(raw);
      if (!o || !(o.v >= 1 && o.v <= 7)) return false;
      if (!o.cellColor || o.cellColor.length !== ROWS * COLS) return false;
      if (!o.cellId || o.cellId.length !== ROWS * COLS) return false;
      if (!o.hp || o.hp.length !== ROWS * COLS) return false;
      S.cellColor.set(o.cellColor);
      S.cellId.set(o.cellId);
      S.hp.set(o.hp);
      S.spark.fill(0);
      if (o.spark && o.spark.length === ROWS * COLS) S.spark.set(o.spark);
      S.jolly.fill(0);
      if (o.jolly && o.jolly.length === ROWS * COLS) S.jolly.set(o.jolly);
      S.hold = Math.max(0, o.hold | 0);
      S.maxRows = Math.max(0, o.maxRows | 0);
      S.pendingSpark = Math.max(0, o.pendingSpark | 0);
      S.nextId = o.nextId | 0;
      S.score = o.score | 0;
      if (typeof o.best === 'number' && o.best > S.best) S.best = o.best;
      if (typeof o.bestAttack === 'number' && o.bestAttack > S.bestAttack) S.bestAttack = o.bestAttack;
      if (typeof o.bestDaily === 'number' && o.bestDaily > S.bestDaily) S.bestDaily = o.bestDaily;
      if (typeof o.bestSlide === 'number' && o.bestSlide > S.bestSlide) S.bestSlide = o.bestSlide;
      S.combo = o.combo | 0;
      S.bestCombo = Math.max(S.combo, o.bestCombo | 0);
      S.rows = Math.max(0, o.rows | 0);
      S.sparksDone = Math.max(0, o.sparksDone | 0);
      S.timeGained = Math.max(0, o.timeGained | 0);
      S.beatRecord = !!o.beatRecord;
      S.prevRecord = Math.max(0, o.prevRecord | 0);
      for (var pk = 0; pk < PW_KEYS.length; pk++) {
        S.powers[PW_KEYS[pk]] = clampPower(o.powers && o.powers[PW_KEYS[pk]]);
      }
      S.armed = null;
      S.handAt = -1;
      S.turn = o.turn | 0;
      // il livello dipende solo dal punteggio: si ricalcola dal salvataggio
      S.level = levelFor(S.score);
      S.nextSpark = typeof o.nextSpark === 'number'
        ? Math.max(SPARK_EVERY, o.nextSpark | 0)
        : (Math.floor(S.score / SPARK_EVERY) + 1) * SPARK_EVERY;
      S.mode = o.mode === 'daily' ? 'daily' : (o.mode === 'attack' ? 'attack' : (o.mode === 'slide' ? 'slide' : 'classic'));
      S.time = typeof o.time === 'number' ? Math.max(0, o.time | 0) : MODES[S.mode].time;
      // una vecchia partita a tempo puo' avere blocchi a due colpi salvati:
      // li' non ci sono, quindi tornano blocchi normali
      if (timedMode()) {
        for (var q = 0; q < S.hp.length; q++) if (S.hp[q] === 2) S.hp[q] = 1;
      }
      S.over = false;
      S.busy = false;
      S.hasGame = true;
      S.gen++;
      // se il salvataggio e' arrivato a meta' di una caduta, nessun blocco
      // deve restare sospeso: quello che ha il vuoto sotto scende subito
      settleAll();
      paint();
      updateScore();
      updateBest();
      updateCombo();
      renderPowers();
      renderLevel();
      renderTimer();
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- audio ---------------- */
  // Sintetizzatore: ogni effetto e' costruito al volo con oscillatori, rumore
  // filtrato e un filo di riverbero. Intonazione e volume cambiano appena ad
  // ogni colpo, cosi' nessun suono e' mai identico al precedente.
  var AC = null, master = null, comp = null, verb = null, noiseBuf = null;
  // scala maggiore su Do: tutte le note restano in accordo fra loro
  var SCALE = [261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 523.25,
    587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66];

  // il contesto si crea una volta sola. SUONI decide se partono gli effetti,
  // MUSICA se parte il sottofondo: due interruttori separati.
  function audioRaw() {
    try {
      if (!AC) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        AC = new Ctx();
        comp = AC.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 20;
        comp.ratio.value = 5;
        comp.attack.value = 0.003;
        comp.release.value = 0.2;
        master = AC.createGain();
        // il volume scelto nelle IMPOSTAZIONI vale per tutti gli effetti
        master.gain.value = Math.max(0, Math.min(1, S.vol == null ? 0.8 : S.vol));
        master.connect(comp);
        comp.connect(AC.destination);
        verb = AC.createConvolver();
        verb.buffer = impulseBuf(1.6, 2.4);
        var wet = AC.createGain();
        wet.gain.value = 0.9;
        verb.connect(wet);
        wet.connect(master);
        noiseBuf = noiseBuffer(2);
      }
      // su iOS il contesto puo' restare "interrupted" (telefonata, app in
      // fondo, blocco schermo): non basta controllare "suspended"
      if (AC.state !== 'running' && AC.resume) {
        try { AC.resume(); } catch (e) { /* riprova al prossimo tocco */ }
      }
      return AC;
    } catch (e) { return null; }
  }
  function audio() {
    if (!S.sound) return null;
    return audioRaw();
  }

  function impulseBuf(sec, decay) {
    var len = Math.max(1, Math.floor(AC.sampleRate * sec));
    var buf = AC.createBuffer(2, len, AC.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  function noiseBuffer(sec) {
    var len = Math.max(1, Math.floor(AC.sampleRate * sec));
    var buf = AC.createBuffer(1, len, AC.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // sfumatura casuale in centesimi di semitono
  function jitter(cents) {
    return Math.pow(2, ((Math.random() * 2 - 1) * (cents || 12)) / 1200);
  }

  function ambient(node, wet) {
    if (wet) {
      try {
        var s = AC.createGain();
        s.gain.value = wet;
        node.connect(s);
        s.connect(verb);
      } catch (e) { /* ignora */ }
    }
    node.connect(master);
  }

  // una nota: attacco breve, coda esponenziale, filtro che puo' muoversi
  function voice(o) {
    var ac = audio();
    if (!ac) return;
    try {
      var t = ac.currentTime + (o.when || 0);
      var osc = ac.createOscillator();
      var g = ac.createGain();
      var out = g;
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, o.f), t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + (o.glide || o.dur));
      osc.detune.value = (Math.random() * 2 - 1) * (o.detune == null ? 7 : o.detune);
      if (o.cut) {
        var flt = ac.createBiquadFilter();
        flt.type = o.filter || 'lowpass';
        flt.frequency.setValueAtTime(o.cut, t);
        if (o.cut2) flt.frequency.exponentialRampToValueAtTime(Math.max(60, o.cut2), t + o.dur);
        flt.Q.value = o.q == null ? 0.9 : o.q;
        g.connect(flt);
        out = flt;
      }
      var a = o.a == null ? 0.006 : o.a;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, o.vol == null ? 0.06 : o.vol), t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.dur);
      osc.connect(g);
      ambient(out, o.wet || 0);
      osc.start(t);
      osc.stop(t + a + o.dur + 0.05);
    } catch (e) { /* ignora */ }
  }

  // rumore filtrato: scoppi, colpi, whoosh
  function noise(o) {
    var ac = audio();
    if (!ac) return;
    try {
      var t = ac.currentTime + (o.when || 0);
      var src = ac.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      src.playbackRate.value = o.rate || 1;
      var flt = ac.createBiquadFilter();
      flt.type = o.filter || 'lowpass';
      flt.frequency.setValueAtTime(o.cut || 1200, t);
      if (o.cut2) flt.frequency.exponentialRampToValueAtTime(Math.max(60, o.cut2), t + o.dur);
      flt.Q.value = o.q == null ? 0.7 : o.q;
      var g = ac.createGain();
      var a = o.a == null ? 0.004 : o.a;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, o.vol == null ? 0.1 : o.vol), t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.dur);
      src.connect(flt);
      flt.connect(g);
      ambient(g, o.wet || 0);
      src.start(t);
      src.stop(t + a + o.dur + 0.05);
    } catch (e) { /* ignora */ }
  }

  function beep(freq, dur, type, vol) {
    voice({ f: freq, dur: dur || 0.09, type: type || 'square', vol: vol || 0.05 });
  }

  // il pezzo scivola nella riga: tic secco + tonfo cortissimo
  function sfxSlide() {
    noise({ dur: 0.05, vol: 0.045, filter: 'bandpass', cut: 2200 + Math.random() * 1200, q: 1.3 });
    voice({ f: 300 * jitter(40), f2: 150, dur: 0.09, type: 'triangle', vol: 0.05, cut: 1800 });
  }

  // un blocco che si assesta: tonfo basso con un po' di polvere
  function sfxFall() {
    voice({ f: 140 * jitter(60), f2: 58, dur: 0.18, type: 'sine', vol: 0.1, wet: 0.12 });
    noise({ dur: 0.08, vol: 0.04, cut: 1100, cut2: 240 });
  }

  // la riga nuova entra da sotto: motore che sale e sciacquio
  function sfxRise() {
    var d = Math.max(0.3, (T.rise / 1000) * 0.95);
    voice({ f: 78, f2: 168, dur: d, type: 'triangle', vol: 0.06, cut: 520, cut2: 2400, q: 1.6, wet: 0.16 });
    noise({ dur: d * 0.9, vol: 0.035, filter: 'bandpass', cut: 260, cut2: 1600, q: 0.6, wet: 0.2 });
    voice({ f: 620 * jitter(20), dur: 0.16, type: 'sine', vol: 0.02, when: d * 0.75, wet: 0.4 });
  }

  // il corpo dello scoppio: sub-basso + detriti
  function boom(vol, when) {
    voice({ f: 118 * jitter(30), f2: 34, dur: 0.6, type: 'sine', vol: vol, when: when || 0, wet: 0.22 });
    noise({ dur: 0.5, vol: vol * 2.1, cut: 4200, cut2: 160, when: when || 0, wet: 0.3 });
  }

  // vibrazione: dall'APK passa dal ponte nativo (AndroidVibe, in
  // MainActivity) che usa il canale sveglia a ampiezza piena, perche' la
  // Vibration API del WebView non e' affidabile; se il ponte manca si usa
  // navigator.vibrate, che funziona nei browser Android (Chrome) e su iOS
  // non esiste (li' semplicemente non succede niente).
  // Dipende dall'interruttore VIBRA, non da SUONI: chi gioca in silenzio la
  // vuole. Non e' il feedback di sistema "vibrazione al tocco": quella
  // impostazione puo' restare spenta, qui si chiama direttamente il vibratore.
  function buzz(ms) {
    if (!S.vibe) return;
    ms = Math.max(1, (ms | 0) || 12);
    var bridge = window.AndroidVibe;
    if (bridge && typeof bridge.buzz === 'function') {
      try { bridge.buzz(ms); return; } catch (e) { /* prova sotto */ }
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch (e) { /* ignora */ }
    }
  }

  // righe chiuse: botto + accordo che cresce con le righe e con la catena.
  // Una riga sola resta sobria (botto + due note), da due in su si apre.
  function sfxClear(n, chain) {
    n = Math.max(1, n || 1);
    chain = chain || 0;
    var big = Math.min(3, n - 1) + Math.min(2, chain);
    boom(0.15 + big * 0.03, 0);

    var chord = n >= 3 ? [6, 8, 10, 11] : n === 2 ? [6, 8, 10] : [6, 8];
    var up = Math.min(3, chain);
    for (var i = 0; i < chord.length; i++) {
      var f = SCALE[Math.min(SCALE.length - 1, chord[i] + up)];
      voice({ f: f, dur: 0.55 - i * 0.05, type: 'triangle', vol: 0.055, when: 0.02 + i * 0.04, cut: 5200, wet: 0.3 });
    }

    if (n >= 2 || chain > 0) {
      // scintille in salita: la roba grossa si sente subito
      var len = Math.min(8, n + chain + 2);
      for (var s = 0; s < len; s++) {
        voice({
          f: SCALE[Math.min(12, 8 + (s % 4) + up)], dur: 0.22, type: 'square', vol: 0.02,
          when: 0.06 + s * 0.035, cut: 6000, wet: 0.35
        });
      }
    }
  }

  // vibrazione delle righe esplose: UNA riga 45 ms, due o piu' (anche in
  // sequenza) 75 ms. Chiamata solo da resolveRows, mai al tocco e mai per
  // bonus o power-up: cosi' il telefono vibra unicamente quando salta una riga.
  function vibeClear(n, chain) {
    n = Math.max(1, n || 1);
    chain = chain || 0;
    buzz(n >= 2 || chain > 0 ? 75 : 45);
  }

  // bonus conquistato: fanfara con accordo, campanelle e coda riverberata
  function sfxBonus() {
    var seq = [523.25, 659.25, 783.99, 1046.50];
    for (var k = 0; k < seq.length; k++) {
      voice({ f: seq[k], dur: 0.4, type: 'triangle', vol: 0.065, when: k * 0.08, cut: 6000, wet: 0.4 });
      voice({ f: seq[k] * 1.01, dur: 0.32, type: 'sawtooth', vol: 0.016, when: k * 0.08, cut: 2400, wet: 0.2 });
    }
    voice({ f: 88, f2: 55, dur: 0.28, type: 'sine', vol: 0.11, wet: 0.15 });
    for (var s = 0; s < 5; s++) {
      voice({ f: 2093 * jitter(60) * Math.pow(1.12, s), dur: 0.6, type: 'sine', vol: 0.018, when: 0.36 + s * 0.05, wet: 0.7 });
    }
    noise({ dur: 0.7, vol: 0.04, filter: 'highpass', cut: 2600, when: 0.34, wet: 0.5 });
  }

  // il blocco scintilla entra in tavola: campanella che luccica
  function sfxSparkIn() {
    voice({ f: 1318.5 * jitter(10), dur: 0.5, type: 'sine', vol: 0.05, wet: 0.6 });
    voice({ f: 1975.5 * jitter(10), dur: 0.4, type: 'triangle', vol: 0.026, when: 0.07, wet: 0.55 });
    noise({ dur: 0.5, vol: 0.02, filter: 'highpass', cut: 5200, wet: 0.6 });
  }

  function sfxBad() {
    voice({ f: 150, f2: 80, dur: 0.16, type: 'sawtooth', vol: 0.05, cut: 900, cut2: 300 });
    voice({ f: 152 * jitter(50), f2: 84, dur: 0.14, type: 'square', vol: 0.02 });
  }

  // il blocco scintilla chiuso esplode: bomba piena. Con piu' scintille nello
  // stesso turno la bomba diventa piu' grossa e piu' cupa (mega esplosione).
  function sfxSparkBoom(n) {
    var k = Math.min(Math.max(n | 0, 1), 5) - 1;
    boom(0.34 + k * 0.07, 0);
    voice({ f: 64 - k * 5, f2: 30, dur: 0.9 + k * 0.14, type: 'sine', vol: 0.16 + k * 0.02, wet: 0.3 });
    noise({ dur: 0.6 + k * 0.12, vol: Math.min(0.24, 0.14 + k * 0.025), filter: 'bandpass', cut: 3000, cut2: 400, q: 0.9, wet: 0.35 });
    if (k > 0) {
      boom(0.2 + k * 0.03, 0.1);
      voice({ f: 44 - k * 2, f2: 22, dur: 1.1 + k * 0.1, type: 'sine', vol: 0.1 + k * 0.02, when: 0.05, wet: 0.35 });
      noise({ dur: 0.8, vol: 0.1, filter: 'lowpass', cut: 900, cut2: 200, when: 0.12, wet: 0.4 });
    }
  }

  // bonus usato: ognuno ha il suo carattere
  function sfxPower(kind) {
    if (kind === 'hand') {
      noise({ dur: 0.16, vol: 0.05, filter: 'bandpass', cut: 900, cut2: 2600, q: 1.6 });
      voice({ f: 320, f2: 640, dur: 0.2, type: 'triangle', vol: 0.04, wet: 0.2 });
      return;
    }
    if (kind === 'hold') {
      voice({ f: 220, f2: 330, dur: 0.5, type: 'sine', vol: 0.06, wet: 0.3 });
      voice({ f: 165, f2: 110, dur: 0.6, type: 'triangle', vol: 0.04, when: 0.05, wet: 0.3 });
      return;
    }
    if (kind === 'hammer') {
      noise({ dur: 0.12, vol: 0.09, filter: 'bandpass', cut: 1800, cut2: 700, q: 3 });
      voice({ f: 480 * jitter(30), f2: 220, dur: 0.2, type: 'square', vol: 0.05, cut: 2600, wet: 0.2 });
      boom(0.12, 0.01);
    } else {
      noise({ dur: 0.55, vol: 0.1, filter: 'bandpass', cut: 500, cut2: 3600, q: 1.4, wet: 0.25 });
      voice({ f: 180, f2: 900, dur: 0.5, type: 'sawtooth', vol: 0.04, cut: 1200, cut2: 5000, wet: 0.2 });
      boom(0.1, 0.35);
    }
  }

  // fine partita: discesa lunga e cupa
  function sfxOver() {
    var seq = [392, 349.23, 311.13, 261.63];
    for (var i = 0; i < seq.length; i++) {
      voice({ f: seq[i], dur: 0.5, type: 'triangle', vol: 0.08, when: i * 0.18, cut: 2200, cut2: 700, wet: 0.4 });
    }
    voice({ f: 70, f2: 32, dur: 1.2, type: 'sine', vol: 0.13, when: 0.1, wet: 0.3 });
    noise({ dur: 0.9, vol: 0.05, cut: 800, cut2: 120, when: 0.2, wet: 0.4 });
  }

  // livello raggiunto: tre note che salgono
  function sfxLevel() {
    var seq = [523.25, 659.25, 880.00];
    for (var i = 0; i < seq.length; i++) {
      voice({ f: seq[i] * jitter(14), dur: 0.26, type: 'triangle', vol: 0.05, when: i * 0.07, cut: 5200, wet: 0.3 });
    }
  }

  /* ---------------- musica generata ---------------- */
  // Un giro di sedici ottavi costruito al volo: basso, arpeggio e un click
  // leggero. Nessun file audio, solo oscillatori, quindi qualche centinaio
  // di byte. Ha un volume suo e un interruttore suo (MUSICA), indipendente
  // dai suoni: chi vuole silenzio totale spegne entrambi.
  var MUS = { timer: 0, step: 0, at: 0, gain: null };
  var MUS_BUS = 0.7;                          // guadagno massimo della musica
  var MUS_STEP = 0.142;                       // ottavi, circa 105 BPM
  var MUS_LEAD = [0, 2, 4, 2, 4, 6, 4, 2, 0, 2, 4, 6, 7, 6, 4, 2];
  var MUS_BASS = [0, 0, 3, 3, 4, 4, 2, 2];

  function musTone(f, dur, type, vol, when, cut) {
    var ac = audioRaw();
    if (!ac || !MUS.gain) return;
    try {
      var t = Math.max(ac.currentTime, when || ac.currentTime);
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = type || 'triangle';
      osc.frequency.setValueAtTime(Math.max(20, f), t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, vol || 0.02), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      if (cut) {
        var flt = ac.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = cut;
        osc.connect(flt);
        flt.connect(g);
      } else {
        osc.connect(g);
      }
      g.connect(MUS.gain);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } catch (e) { /* ignora */ }
  }

  // una battuta di sedici ottavi: il basso tiene il tempo, l'arpeggio disegna
  // la melodia e il click segna i quarti
  function musBar(step, t) {
    var lead = MUS_LEAD[step];
    musTone(SCALE[lead] * 2, 0.13, 'triangle', 0.055, t, 4200);
    if (step % 4 === 0) {
      var b = MUS_BASS[(step / 4) | 0] || 0;
      musTone(SCALE[b] / 2, 0.55, 'sine', 0.1, t, 900);
      musTone(SCALE[b] * 2, 0.09, 'square', 0.014, t, 1800);
    }
    if (step % 8 === 2) musTone(1568, 0.03, 'square', 0.012, t, 6000);
  }

  function musicTick() {
    var ac = audioRaw();
    if (!ac || !MUS.gain) return;
    // se il contesto e' stato in pausa (telefonata, app in fondo) il clock
    // della musica e' rimasto indietro: si riallinea invece di suonare
    // una raffica di note vecchie
    if (MUS.at < ac.currentTime - 0.2) MUS.at = ac.currentTime + 0.08;
    var guard = 0;
    while (MUS.at < ac.currentTime + 0.4 && guard++ < 10) {
      musBar(MUS.step, MUS.at);
      MUS.step = (MUS.step + 1) % 16;
      MUS.at += MUS_STEP;
    }
  }

  function musicStart() {
    if (!S.music) return;
    var ac = audioRaw();
    if (!ac) return;
    if (!MUS.gain) {
      MUS.gain = ac.createGain();
      MUS.gain.gain.value = 0;
      MUS.gain.connect(master || ac.destination);
    }
    MUS.gain.gain.cancelScheduledValues(ac.currentTime);
    MUS.gain.gain.linearRampToValueAtTime(MUS_BUS * Math.max(0, Math.min(1, S.mvol)), ac.currentTime + 1.2);
    if (MUS.timer) return;
    MUS.step = 0;
    MUS.at = ac.currentTime + 0.08;
    MUS.timer = setInterval(musicTick, 140);
  }

  function musicStop() {
    if (MUS.timer) { clearInterval(MUS.timer); MUS.timer = 0; }
    var ac = audioRaw();
    if (ac && MUS.gain) {
      try {
        MUS.gain.gain.cancelScheduledValues(ac.currentTime);
        MUS.gain.gain.linearRampToValueAtTime(0.0001, ac.currentTime + 0.5);
      } catch (e) { /* ignora */ }
    }
  }

  function musicSet(on) {
    S.music = !!on;
    saveStore();
    if (S.music) musicStart(); else musicStop();
  }

  // volume degli effetti: vale subito, anche a suoni accesi da un pezzo
  function applySfxVol() {
    var v = Math.max(0, Math.min(1, S.vol));
    if (!master) return;
    try { master.gain.value = v; } catch (e) { /* ignora */ }
  }

  // volume della musica: il bus viene riportato al nuovo valore senza farlo
  // ripartire da capo
  function applyMusicVol() {
    var ac = audioRaw();
    if (!ac || !MUS.gain) return;
    try {
      MUS.gain.gain.cancelScheduledValues(ac.currentTime);
      MUS.gain.gain.linearRampToValueAtTime(
        MUS_BUS * Math.max(0, Math.min(1, S.mvol)), ac.currentTime + 0.15);
    } catch (e) { /* ignora */ }
  }

  // la musica parte al primo tocco (i browser bloccano l'audio automatico).
  // Ogni tocco riprova anche a sbloccare il contesto: se iOS lo ha messo in
  // pausa mentre l'app era in fondo, senza questo la musica restava muta
  // finche' non si spegneva e riaccendeva dalle impostazioni.
  var musicBooted = false;
  function resumeAudio() {
    var ac = audioRaw();
    if (ac && ac.state !== 'running' && ac.resume) {
      try { ac.resume(); } catch (e) { /* ignora */ }
    }
    return ac;
  }
  function bootMusic() {
    resumeAudio();
    if (musicBooted) {
      if (S.music && !MUS.timer) musicStart();
      return;
    }
    musicBooted = true;
    if (S.music) musicStart();
  }

  /* ---------------- indici e rendering ---------------- */
  function newPieceId() {
    S.nextId = (S.nextId + 1) | 0;
    return S.nextId;
  }

  // la griglia (S.cellColor) e' la verita' sui colori, S.cellId dice a quale
  // pezzo appartiene ogni blocco. Due pezzi dello stesso colore che finiscono
  // vicini restano DUE pezzi: il confine non si sposta e un pezzo non cambia
  // lunghezza da solo (un blocco singolo resta singolo per tutta la partita).
  function reindex() {
    S.cellBar.fill(-1);
    S.bars = [];
    for (var r = 0; r < ROWS; r++) {
      var c = 0;
      while (c < COLS) {
        var i = idx(r, c);
        var v = S.cellColor[i];
        if (!v) { c++; continue; }
        var pid = S.cellId[i];
        var run = 1;
        while (c + run < COLS && S.cellColor[i + run] === v && S.cellId[i + run] === pid) run++;
        // sicurezza: un pezzo non supera mai 4 blocchi
        var groups = Math.ceil(run / MAX_PIECE);
        var base = Math.floor(run / groups);
        var extra = run % groups;
        var off = 0;
        for (var q = 0; q < groups; q++) {
          var len = base + (q < extra ? 1 : 0);
          var id = idx(r, c + off);
          S.bars.push({ id: id, row: r, col: c + off, len: len, color: v, pid: pid });
          for (var k = 0; k < len; k++) S.cellBar[idx(r, c + off + k)] = id;
          off += len;
        }
        c += run;
      }
    }
  }

  function paint() {
    for (var i = 0; i < cells.length; i++) {
      var v = S.cellColor[i];
      var c = cells[i];
      if (v) {
        c.classList.add('filled');
        c.classList.toggle('hard', S.hp[i] === 2);
        c.classList.toggle('spark', S.spark[i] === 1);
        // il ghiaccio spegne l'arcobaleno: finche' e' ghiacciato il jolly
        // vale come un blocco normale e non passa sopra gli altri
        c.classList.toggle('jolly', freeJolly(i));
        c.classList.toggle('roam', freeRoam(i));
        c.style.setProperty('--c', COLORS[v - 1]);
      } else {
        c.classList.remove('filled', 'hard', 'spark', 'jolly', 'roam');
      }
    }
    // dentro un pezzo i blocchi si toccano; tra pezzi diversi resta lo stacco
    for (var r = 0; r < ROWS; r++) {
      for (var cc = 0; cc < COLS; cc++) {
        var j = idx(r, cc);
        var id = S.cellBar[j];
        var filled = !!S.cellColor[j];
        var jl = filled && cc > 0 && S.cellBar[j - 1] === id && id !== -1;
        var jr = filled && cc < COLS - 1 && S.cellBar[j + 1] === id && id !== -1;
        cells[j].classList.toggle('joinl', jl);
        cells[j].classList.toggle('joinr', jr);
      }
    }
  }

  function updateScore() {
    scoreEl.textContent = String(S.score);
    renderGoal();
  }

  // quanto manca al record: una riga sola sotto il punteggio, e quando lo si
  // supera resta li' a dirlo invece di sparire
  function renderGoal() {
    if (!goalEl) return;
    var rec = S[recKey()];
    var live = S.hasGame && !S.over;
    if (live && S.beatRecord) {
      if (goalEl.hidden) { goalEl.hidden = false; fitLayout(); }
      goalEl.textContent = 'RECORD BATTUTO';
      goalEl.classList.add('beat');
      return;
    }
    goalEl.classList.remove('beat');
    if (!live || rec <= 0 || S.score >= rec) {
      if (!goalEl.hidden) { goalEl.hidden = true; fitLayout(); }
      return;
    }
    if (goalEl.hidden) { goalEl.hidden = false; fitLayout(); }
    goalEl.textContent = 'mancano ' + (rec - S.score) + ' al record';
  }
  function updateBest() {
    bestEl.textContent = String(S[recKey()]);
  }

  function renderLevel() { levelEl.textContent = 'LV ' + S.level; }

  // PAUSA RIGHE: quanti turni mancano prima che la pila riprenda a salire
  function renderHold() {
    if (holdEl) {
      if (S.hold > 0 && S.hasGame && !S.over) {
        holdEl.hidden = false;
        holdEl.textContent = 'PAUSA ' + S.hold;
      } else {
        holdEl.hidden = true;
      }
    }
    // il tasto pausa esiste solo mentre c'e' una partita da mettere in pausa
    if (pauseBtn) pauseBtn.hidden = !(S.hasGame && !S.over);
  }

  /* ---------------- orologio della modalita' ATTACCO ---------------- */
  var clockId = 0;
  var clockLast = 0;

  // l'orologio sta fermo nel menu, a partita finita e quando l'app e' in fondo
  function clockPaused() {
    return !timedMode() || S.over || !S.hasGame ||
      !overlay.classList.contains('hidden') || document.hidden;
  }

  function renderTimer() {
    if (!timedMode() || S.over || !S.hasGame) {
      if (!timerEl.hidden) {
        timerEl.hidden = true;
        // l'orologio sta nell'HUD: quando sparisce la tavola puo' tornare
        // un po' piu' grande, quando compare si stringe
        fitLayout();
      }
      timerEl.classList.remove('low', 'full');
      return;
    }
    var left = Math.max(0, Math.ceil(S.time / 1000));
    var m = Math.floor(left / 60);
    var ss = left % 60;
    if (timerEl.hidden) {
      timerEl.hidden = false;
      fitLayout();
    }
    timerEl.textContent = m + ':' + (ss < 10 ? '0' : '') + ss;
    timerEl.classList.toggle('low', S.time <= 15000);
    // al tetto il cronometro lo dice: niente piu' bonus buttati in silenzio.
    // La fascia e' di 3 secondi, cosi' dopo l'ultimo bonus resta visibile
    // invece di spegnersi al tick successivo
    timerEl.classList.toggle('full', S.time >= (TIME_MAX - 3) * 1000);
  }

  // riga chiusa in ATTACCO: secondi guadagnati, con il lampo sul cronometro
  // e il "+5s" che sale sopra la tavola
  var capToastAt = 0;
  // al tetto si avvisa, senza ripetere il messaggio a ogni riga
  function showTimeCap() {
    var now = Date.now();
    if (now - capToastAt < 3500) return;
    capToastAt = now;
    timerEl.classList.remove('gain');
    void timerEl.offsetWidth;
    timerEl.classList.add('gain');
    setTimeout(function () { timerEl.classList.remove('gain'); }, 750);
    showToast('TEMPO AL MASSIMO (9:59) \u00b7 bonus non aggiunto');
  }

  function addTime(rows) {
    if (!timedMode() || S.over || !S.hasGame) return 0;
    return addTimeSecs(TIME_BONUS[Math.min(rows, 5)]);
  }

  // secondi esatti (serve anche al PERFECT CLEAR, che non e' una riga)
  function addTimeSecs(secs) {
    if (!timedMode() || S.over || !S.hasGame || !secs) return 0;
    var room = TIME_MAX * 1000 - S.time;
    if (room <= 0) { showTimeCap(); return 0; }
    // quanto entra davvero: al tetto si aggiunge solo lo spazio rimasto
    var added = Math.min(room, secs * 1000);
    S.time += added;
    S.timeGained += added;
    renderTimer();
    timerEl.classList.remove('gain');
    void timerEl.offsetWidth;
    timerEl.classList.add('gain');
    setTimeout(function () { timerEl.classList.remove('gain'); }, 750);
    popTime(added / 1000);
    if (S.time >= TIME_MAX * 1000) showTimeCap();
    return added / 1000;
  }

  function clockTick() {
    var now = Date.now();
    var dt = now - clockLast;
    clockLast = now;
    if (clockPaused()) return;
    S.time = Math.max(0, S.time - dt);
    renderTimer();
    if (S.time <= 0) endAttack();
  }

  function startClock() {
    if (!clockId) clockId = setInterval(clockTick, 200);
    clockLast = Date.now();
  }

  function stopClock() {
    if (clockId) { clearInterval(clockId); clockId = 0; }
  }

  // tempo finito: si aspetta la fine della mossa in corso, poi si chiude
  function endAttack() {
    if (S.over) return;
    // un bonus arrivato mentre l'orologio segnava zero rimette tempo: la
    // partita continua invece di chiudersi con i secondi appena guadagnati
    if (S.time > 0) { renderTimer(); return; }
    if (S.busy) { setTimeout(endAttack, 250); return; }
    gameOver('time');
  }

  // livello raggiunto con il punteggio: la soglia successiva e' piu' in la'
  // della precedente (+400 ogni volta), e il livello non si ferma al sesto:
  // oltre il sesto resta ferma solo la difficolta'
  function levelFor(points) {
    var lv = 1, at = 0, step = RAMP.first;
    while (lv < 99 && points >= at + step) {
      at += step;
      step += RAMP.stepUp;
      lv++;
    }
    return lv;
  }

  // punti necessari per passare al livello successivo
  function nextLevelAt() {
    var at = 0, step = RAMP.first;
    for (var lv = 1; lv < S.level; lv++) {
      at += step;
      step += RAMP.stepUp;
    }
    return at + step;
  }

  // nuovo livello: le righe si stringono fino al sesto, e ogni livello regala
  // un bonus (martello o razzo)
  function levelUp(lv) {
    S.level = lv;
    renderLevel();
    levelEl.classList.remove('up');
    void levelEl.offsetWidth;
    levelEl.classList.add('up');
    setTimeout(function () { levelEl.classList.remove('up'); }, 1400);
    sfxLevel();
    var got = grantBonus(true);
    if (S.over) return;
    showToast('LIVELLO ' + lv + (lv <= RAMP.maxLv ? ': righe piu strette' : '') +
      (got ? ' \u00b7 + ' + got : ''));
  }

  function updateCombo() {
    if (S.combo > S.bestCombo) S.bestCombo = S.combo;
    if (S.combo > 1) missionHit('combo', S.combo, true);
    if (S.combo > 1) {
      comboEl.textContent = 'COMBO x' + S.combo;
      comboEl.classList.add('on');
    } else {
      comboEl.classList.remove('on');
    }
  }

  function renderPowers() {
    powerEls.forEach(function (el) {
      var k = el.dataset.pw;
      var n = S.powers[k] || 0;
      el.querySelector('.pw-n').textContent = String(n);
      el.dataset.empty = n > 0 ? '0' : '1';
      el.classList.toggle('armed', S.armed === k);
    });
  }


  /* ---------------- geometria ---------------- */
  function freeAt(r, c) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
    return S.cellColor[idx(r, c)] === 0;
  }

  /* ---------------- animazione dei blocchi ---------------- */
  // ogni blocco che si sposta viene disegnato sopra la griglia (dove c'e' il
  // clip della board) e poi arriva a destinazione: niente teletrasporti
  function cellRelIn(b, i) {
    var r = cells[i].getBoundingClientRect();
    return {
      x: r.left - b.left - boardEl.clientLeft,
      y: r.top - b.top - boardEl.clientTop,
      w: r.width,
      h: r.height
    };
  }
  function cellRel(i) { return cellRelIn(boardEl.getBoundingClientRect(), i); }

  function fly(moves, ms, ease) {
    return new Promise(function (resolve) {
      if (!moves.length) { resolve(); return; }
      var b = boardEl.getBoundingClientRect();
      var nodes = [];
      var deltas = [];
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i];
        var from = m.fromRect || cellRelIn(b, m.from);
        var to = cellRelIn(b, m.to);
        var el = document.createElement('i');
        el.className = 'fly';
        el.style.left = from.x + 'px';
        el.style.top = from.y + 'px';
        el.style.width = (from.w + (m.jr ? GAP : 0)) + 'px';
        el.style.height = from.h + 'px';
        if (m.jl) {
          el.style.borderTopLeftRadius = el.style.borderBottomLeftRadius = '0';
        } else {
          el.style.borderLeftWidth = '2px';
        }
        if (m.jr) {
          el.style.borderTopRightRadius = el.style.borderBottomRightRadius = '0';
        } else {
          el.style.borderRightWidth = '2px';
        }
        el.style.setProperty('--c', COLORS[m.color - 1]);
        if (m.hp === 2) el.classList.add('hard');
        if (m.sp) el.classList.add('spark');
        boardEl.appendChild(el);
        nodes.push(el);
        deltas.push({ dx: to.x - from.x, dy: to.y - from.y });
      }
      void boardEl.offsetWidth;
      // animazione dichiarativa (Web Animations): parte sempre, anche sui
      // browser che a volte perdono le transizioni CSS impostate a mano
      var tr = 'transform ' + ms + 'ms ' + (ease || 'cubic-bezier(.45,0,.55,1)');
      for (var k = 0; k < nodes.length; k++) {
        var nk = nodes[k];
        var shift = 'translate3d(' + deltas[k].dx + 'px,' + deltas[k].dy + 'px,0)';
        var an = null;
        if (nk.animate) {
          try {
            an = nk.animate(
              [{ transform: 'translate3d(0,0,0)' }, { transform: shift }],
              { duration: ms, easing: ease || 'cubic-bezier(.45,0,.55,1)', fill: 'forwards' }
            );
          } catch (e) { an = null; }
        }
        if (!an) {
          nk.style.transition = tr;
          nk.style.transform = shift;
        }
      }
      setTimeout(function () {
        for (var j = 0; j < nodes.length; j++) {
          if (nodes[j].parentNode) nodes[j].parentNode.removeChild(nodes[j]);
        }
        resolve();
      }, ms + 30);
    });
  }

  /* caduta fluida: mentre i blocchi scendono la griglia NON cambia. I blocchi
     veri restano nascosti dov'erano e a muoversi sono solo copie leggere,
     ognuna con una sola animazione "transform" sul compositore. Lo stato
     passa alla nuova posizione quando la copia e' arrivata, con le
     transizioni spente: il blocco vero compare esattamente dove si trova la
     copia, senza dissolvenze, zoom o refresh del tabellone. */
  var FALL_EASE = 'cubic-bezier(.22,.61,.36,1)';

  // applica un cambio di stato senza animare i blocchi (nessun fade/zoom)
  function instant(fn) {
    gridEl.classList.add('noanim');
    fn();
    void gridEl.offsetWidth;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { gridEl.classList.remove('noanim'); });
    });
  }

  function fallTime(rows) {
    var d = T.fallMin + (rows - 1) * T.fallStep;
    return Math.max(140, Math.min(T.fallMax, d));
  }

  function slideFalls(moves) {
    return new Promise(function (resolve) {
      if (!moves.length) { resolve(); return; }
      var g = S.gen;

      // misure di partenza e arrivo, prima di toccare qualsiasi cosa
      var bb = boardEl.getBoundingClientRect();
      var plan = [];
      for (var i = 0; i < moves.length; i++) {
        var m = moves[i];
        var rows = Math.floor(m.to / COLS) - Math.floor(m.from / COLS);
        plan.push({
          m: m,
          from: cellRelIn(bb, m.from),
          to: cellRelIn(bb, m.to),
          rows: rows > 0 ? rows : 1
        });
      }

      var nodes = [];
      var flights = [];
      var wait = 0;
      var landed = false;
      var timer = 0;

      // atterraggio: stato e blocchi veri nello stesso identico momento
      function land() {
        if (landed) return;
        landed = true;
        clearTimeout(timer);
        if (S.gen !== g) { resolve(); return; }
        instant(function () {
          applyMoves(moves);
          paint();
          for (var j = 0; j < nodes.length; j++) {
            if (nodes[j].parentNode) nodes[j].parentNode.removeChild(nodes[j]);
          }
          for (var q = 0; q < plan.length; q++) {
            cells[plan[q].m.from].classList.remove('flying');
          }
        });
        resolve();
      }

      for (var k = 0; k < plan.length; k++) {
        var p = plan[k];
        // il blocco vero sparisce subito: resta solo la copia
        cells[p.m.from].classList.add('flying');

        var el = document.createElement('i');
        el.className = 'fly ffall';
        el.style.left = p.from.x + 'px';
        el.style.top = p.from.y + 'px';
        el.style.width = (p.from.w + (p.m.jr ? GAP : 0)) + 'px';
        el.style.height = p.from.h + 'px';
        if (p.m.jl) {
          el.style.borderTopLeftRadius = el.style.borderBottomLeftRadius = '0';
        } else {
          el.style.borderLeftWidth = '2px';
        }
        if (p.m.jr) {
          el.style.borderTopRightRadius = el.style.borderBottomRightRadius = '0';
        } else {
          el.style.borderRightWidth = '2px';
        }
        el.style.setProperty('--c', COLORS[p.m.color - 1]);
        if (p.m.hp === 2) el.classList.add('hard');
        if (p.m.sp) el.classList.add('spark');
        boardEl.appendChild(el);
        nodes.push(el);

        var dur = fallTime(p.rows);
        var shift = 'translate3d(' + (p.to.x - p.from.x) + 'px,' + (p.to.y - p.from.y) + 'px,0)';
        var anim = null;
        if (el.animate) {
          try {
            anim = el.animate(
              [{ transform: 'translate3d(0,0,0)' }, { transform: shift }],
              { duration: dur, easing: FALL_EASE, fill: 'forwards' }
            );
          } catch (e) { anim = null; }
        }
        if (anim && anim.finished) {
          flights.push(anim.finished.catch(function () {}));
        } else {
          el.style.transition = 'transform ' + dur + 'ms ' + FALL_EASE;
          void el.offsetWidth;
          el.style.transform = shift;
        }
        if (dur > wait) wait = dur;
      }

      if (flights.length) {
        Promise.all(flights).then(land);
        timer = setTimeout(land, wait + 320);   // rete di sicurezza
      } else {
        timer = setTimeout(land, wait + 20);
      }
    });
  }

  function applyMoves(moves) {
    var items = [];
    for (var i = 0; i < moves.length; i++) {
      items.push({
        to: moves[i].to, color: moves[i].color, hp: moves[i].hp || 1,
        id: moves[i].id || 0, sp: moves[i].sp ? 1 : 0,
        jy: moves[i].jy | 0
      });
    }
    for (var j = 0; j < moves.length; j++) {
      S.cellColor[moves[j].from] = 0;
      S.hp[moves[j].from] = 0;
      S.cellId[moves[j].from] = 0;
      S.spark[moves[j].from] = 0;
      S.jolly[moves[j].from] = 0;
    }
    for (var k = 0; k < items.length; k++) {
      S.cellColor[items[k].to] = items[k].color;
      S.hp[items[k].to] = items[k].hp;
      S.cellId[items[k].to] = items[k].id;
      S.spark[items[k].to] = items[k].sp;
      S.jolly[items[k].to] = items[k].jy;
    }
    reindex();
  }

  /* ---------------- gravità ---------------- */
  // un pezzo cade INTERO: puo' scendere solo se tutte le sue colonne sono
  // libere, e si ferma appena una delle sue celle trova qualcosa sotto.
  // Niente blocchi che si sfilacciano.
  function fallDistance(grid, row, col, len) {
    var d = ROWS - 1 - row;
    for (var k = 0; k < len; k++) {
      var c = col + k;
      var free = 0;
      for (var r = row + 1; r < ROWS && !grid[idx(r, c)]; r++) free++;
      if (free < d) d = free;
    }
    return d;
  }

  /* ---------------- scivolamento completo ---------------- */
  // in SCIVOLAMENTO si muove una CATENA: parte il pezzo scelto e sale riga per
  // riga. Una riga entra solo se un suo pezzo e' APPOGGIATO a un pezzo del
  // gruppo nella riga subito sotto: i pezzi sono trascinati da quello sul quale
  // stanno, non da quello che hai in mano.
  function slideRows(bar) {
    var out = [];
    if (S.mode !== 'slide') return out;
    var byRow = {};
    for (var i = 0; i < S.bars.length; i++) {
      var b = S.bars[i];
      if (b.row >= bar.row) continue;
      if (!byRow[b.row]) byRow[b.row] = [];
      byRow[b.row].push(b);
    }
    var under = {};
    under[bar.id] = 1;
    var row = bar.row - 1;
    while (row >= 0) {
      var list = byRow[row] || [];
      var unit = [];
      var next = {};
      for (var p = 0; p < list.length; p++) {
        var b2 = list[p];
        var rests = false;
        for (var k = 0; k < b2.len && !rests; k++) {
          var id2 = S.cellBar[idx(row + 1, b2.col + k)];
          if (id2 >= 0 && under[id2]) rests = true;
        }
        if (!rests) continue;
        unit.push(b2);
        next[b2.id] = 1;
      }
      if (!unit.length) break;
      out.push({ row: row, bars: unit });
      under = next;
      row--;
    }
    return out;
  }

  function slideMates(bar) {
    var rows = slideRows(bar);
    var out = [];
    for (var i = 0; i < rows.length; i++) out = out.concat(rows[i].bars);
    return out;
  }

  // spazio di una riga: conta il pezzo piu' stretto, e i pezzi della riga si
  // muovono insieme (le celle del gruppo nella riga non fanno da ostacolo)
  function rowRoom(unit) {
    var mov = {};
    var i, k, j;
    for (i = 0; i < unit.bars.length; i++) {
      for (k = 0; k < unit.bars[i].len; k++) {
        mov[idx(unit.row, unit.bars[i].col + k)] = 1;
      }
    }
    var left = COLS, right = COLS;
    for (i = 0; i < unit.bars.length; i++) {
      var b = unit.bars[i];
      var l = 0, rt = 0;
      while (b.col - l - 1 >= 0) {
        j = idx(b.row, b.col - l - 1);
        if (S.cellColor[j] && !mov[j]) break;
        l++;
      }
      while (b.col + b.len + rt < COLS) {
        j = idx(b.row, b.col + b.len + rt);
        if (S.cellColor[j] && !mov[j]) break;
        rt++;
      }
      if (l < left) left = l;
      if (rt < right) right = rt;
    }
    return { left: left === COLS ? 0 : left, right: right === COLS ? 0 : right };
  }

  // spazio del solo pezzo scelto, nella sua riga
  function slideFree(bar) {
    return rowRoom({ row: bar.row, bars: [bar] });
  }

  // il blocco arcobaleno passa sopra gli altri: se lo lasci su un blocco va
  // nel primo buco libero che trova, nel verso del trascinamento
  function jollyLand(bar, targetCol) {
    if (targetCol < 0) targetCol = 0;
    if (targetCol > COLS - 1) targetCol = COLS - 1;
    var dir = targetCol >= bar.col ? 1 : -1;
    var c = targetCol;
    for (var pass = 0; pass < 2; pass++) {
      while (c >= 0 && c < COLS) {
        if (c === bar.col) return bar.col;
        if (!S.cellColor[idx(bar.row, c)]) return c;
        c += dir;
      }
      dir = -dir;
      c = targetCol;
    }
    return bar.col;
  }

  // bussola: esplora il vuoto dalla sua cella di partenza, una cella alla
  // volta nelle quattro direzioni (su, giu', destra, sinistra). Restituisce
  // per ogni cella libera raggiungibile la distanza e la cella precedente.
  // La cella di partenza conta libera: il blocco si sposta e la lascia vuota.
  function roamSearch(bar) {
    var start = idx(bar.row, bar.col);
    var dist = {};
    var prev = {};
    dist[start] = 0;
    var queue = [start];
    var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var head = 0; head < queue.length; head++) {
      var cur = queue[head];
      var cr = Math.floor(cur / COLS);
      var cc = cur % COLS;
      for (var d = 0; d < 4; d++) {
        var nr = cr + dirs[d][0];
        var nc = cc + dirs[d][1];
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
        var ni = idx(nr, nc);
        if (dist[ni] !== undefined || S.cellColor[ni]) continue;
        dist[ni] = dist[cur] + 1;
        prev[ni] = cur;
        queue.push(ni);
      }
    }
    return { start: start, dist: dist, prev: prev };
  }

  // percorso libero dalla bussola alla cella scelta (elenco di indici, dalla
  // prima mossa fino alla destinazione). null se un blocco lo impedisce.
  function roamPath(search, goal) {
    if (search.dist[goal] === undefined) return null;
    if (goal === search.start) return [];
    var path = [];
    for (var p = goal; p !== search.start; p = search.prev[p]) path.push(p);
    path.reverse();
    return path;
  }

  // bussola: dove finisce se la lasci in (r,c). Ci arriva solo seguendo il
  // percorso libero (quattro direzioni, mai sopra un blocco), poi cade come
  // gli altri blocchi: scende nel vuoto sotto di lei fino al primo appoggio.
  // La cella di partenza conta vuota, perche' il blocco l'ha lasciata.
  // null = mossa non valida o che riporterebbe la bussola dov'era
  function roamDrop(bar, r, c) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    if (r === bar.row && c === bar.col) return null;
    if (S.cellColor[idx(r, c)]) return null;
    if (!roamPath(roamSearch(bar), idx(r, c))) return null;
    var start = idx(bar.row, bar.col);
    while (r + 1 < ROWS) {
      var below = idx(r + 1, c);
      if (S.cellColor[below] && below !== start) break;
      r++;
    }
    if (r === bar.row && c === bar.col) return null;
    return { row: r, col: c };
  }

  function planPieceFall(grid, bar) {
    var d = fallDistance(grid, bar.row, bar.col, bar.len);
    if (!d) return [];
    var moves = [];
    for (var k = 0; k < bar.len; k++) {
      var c = bar.col + k;
      var v = grid[idx(bar.row, c)];
      if (!v) continue;
      var from = idx(bar.row, c);
      moves.push({
        from: from, to: idx(bar.row + d, c), color: v,
        hp: S.hp[from], id: S.cellId[from],
        sp: S.spark[from], jy: S.jolly[from],
        jl: k > 0, jr: k < bar.len - 1
      });
    }
    return moves;
  }

  // dopo uno scoppio i pezzi interi scendono dal basso verso l'alto
  function planSettle() {
    var grid = S.cellColor.slice();
    var hg = S.hp.slice();
    var bars = S.bars.slice().sort(function (a, b) { return b.row - a.row; });
    var moves = [];
    for (var i = 0; i < bars.length; i++) {
      var bar = bars[i];
      var d = fallDistance(grid, bar.row, bar.col, bar.len);
      if (!d) continue;
      for (var k = 0; k < bar.len; k++) {
        var c = bar.col + k;
        var from = idx(bar.row, c);
        var v = grid[from];
        var h = hg[from] || 1;
        grid[from] = 0;
        hg[from] = 0;
        grid[idx(bar.row + d, c)] = v;
        hg[idx(bar.row + d, c)] = h;
        moves.push({
          from: from, to: idx(bar.row + d, c), color: v,
          hp: h, id: S.cellId[from], sp: S.spark[from], jy: S.jolly[from],
          jl: k > 0, jr: k < bar.len - 1
        });
      }
    }
    return moves;
  }

  function settleAll() {
    applyMoves(planSettle());
    reindex();
  }

  // fa cadere interi tutti i pezzi rimasti sul vuoto, a catena, con animazione
  async function settleAnimated() {
    var g = S.gen;
    for (var pass = 0; pass < 4; pass++) {
      var moves = planSettle();
      if (!moves.length) break;
      sfxFall();
      await slideFalls(moves);
      if (S.gen !== g) return;
    }
  }

  function crackCell(i, delay) {
    var el = cells[i];
    var cr = el.getBoundingClientRect();
    // il cristallo si spacca: schegge bianche e azzurre, non polvere del blocco
    fx.emit(cr.left + cr.width / 2, cr.top + cr.height / 2, '#ffffff', 3, 0.5, delay || 0);
    fx.emit(cr.left + cr.width / 2, cr.top + cr.height / 2, '#a9dcf5', 2, 0.45, (delay || 0) + 40);
    el.classList.add('cracking');
    setTimeout(function () { el.classList.remove('cracking'); }, 380 + (delay || 0));
  }

  // solo il pezzo che hai mosso scende, tutto intero
  function dropPiece(bar) {
    applyMoves(planPieceFall(S.cellColor, bar));
  }

  /* ---------------- righe complete ---------------- */
  function fullRows(skip) {
    var out = [];
    for (var r = 0; r < ROWS; r++) {
      if (skip && skip.indexOf(r) !== -1) continue;
      var ok = true;
      for (var c = 0; c < COLS; c++) {
        if (!S.cellColor[idx(r, c)]) { ok = false; break; }
      }
      if (ok) out.push(r);
    }
    return out;
  }

  async function resolveRows(chain, skip) {
    var g = S.gen;
    chain = chain || 0;
    var rows = fullRows(skip);
    var empty = { rows: 0, runMax: 0, passes: 0 };
    if (!rows.length) return empty;

    // 1) la riga piena si accende per un attimo
    var marks = [];
    for (var a = 0; a < rows.length; a++) {
      for (var c = 0; c < COLS; c++) {
        var mi = idx(rows[a], c);
        cells[mi].classList.add('wclear');
        marks.push(mi);
      }
    }
    await sleep(T.close);
    for (var m = 0; m < marks.length; m++) cells[marks[m]].classList.remove('wclear');
    if (S.gen !== g) return empty;

    // 2) i normali scoppiano, i duri si incrinano (primo colpo). Parte la
    //    riga piu' in basso e sale: righe attaccate esplodono quasi insieme
    //    (doppia/tripla simultanea), righe staccate una dopo l'altra
    //    (in sequenza). Dentro la riga lo scoppio corre da sinistra a destra.
    var sched = burstPlan(rows);
    var cracked = 0;
    var clean = 0;
    var last = 0;
    var n = rows.length;
    if (n > S.maxRows) S.maxRows = n;
    // i blocchi scintilla chiusi dentro le righe scoppiano come bombe
    var sparked = [];

    // impatto: lampo su tutto lo schermo, tabellone che incassa il colpo e,
    // per due o piu' righe, la scritta gigante che piomba dall'alto
    var head = COLORS[S.cellColor[idx(rows[n - 1], 0)] - 1];
    fx.flash(n, head);
    if (n >= 2) {
      // righe piene insieme: DOPPIA, TRIPLA...
      fx.rays(head);
      fx.banner(
        n >= 5 ? 'SUPER' : n === 4 ? 'QUADRUPLA' : n === 3 ? 'TRIPLA' : 'DOPPIA',
        n + ' RIGHE',
        head
      );
      punchBoard(head);
    } else if (chain > 0) {
      // righe in sequenza: la seconda vale come DOPPIA, la terza come TRIPLA
      fx.rays(head);
      fx.banner('COMBO', 'x' + (chain + 1), head);
      punchBoard(head);
    }

    for (var a2 = 0; a2 < rows.length; a2++) {
      var rowHard = false;
      var rowAt = sched[rows[a2]];
      // raggio, luce e detriti a tutto schermo per ogni riga
      fx.rowBoom(rows[a2], COLORS[S.cellColor[idx(rows[a2], 0)] - 1], rowAt, n);
      for (var c2 = 0; c2 < COLS; c2++) {
        var i = idx(rows[a2], c2);
        var at = rowAt + c2 * T.ripple;
        if (at + T.burst > last) last = at + T.burst;
        if (S.hp[i] === 2) {
          cracked++;
          rowHard = true;
          crackCell(i, at);
        } else {
          burst(i, COLORS[S.cellColor[i] - 1], at, rows.length);
        }
      }
      if (!rowHard) clean++;
    }

    var base = LINE_SCORE[Math.min(clean, 5)] + Math.max(0, clean - 5) * 400;
    var chainMult = Math.min(2.5, 1 + chain * 0.5);
    var gain = Math.round(base * chainMult) + cracked * 20;

    addScore(gain);
    S.rows += clean;
    missionHit('rows', clean, false);
    missionHit('multi', n, true);
    popScore('+' + gain, n + chain);
    // in ATTACCO la riga chiusa restituisce anche tempo
    addTime(n);
    sfxClear(n, chain);
    vibeClear(n, chain);
    if (cracked) sfxBad();
    if (n + chain >= 2) shake(n + chain);

    // si toglie lo stato quando l'ultima riga e' gia' a meta' scoppio: lo
    // scoppio finisce sopra le celle vuote, senza tagli a meta' animazione
    await sleep(Math.max(0, last - Math.round(T.burst * 0.5)));
    if (S.gen !== g) return empty;

    // 3) i normali spariscono, i duri restano incrinati al loro posto
    var stillFull = [];
    for (var q = 0; q < rows.length; q++) {
      var left = 0;
      for (var cq = 0; cq < COLS; cq++) {
        var ii = idx(rows[q], cq);
        if (S.hp[ii] === 2) {
          S.hp[ii] = 1;
          left++;
        } else {
          if (S.spark[ii]) sparked.push(ii);
          S.cellColor[ii] = 0;
          S.hp[ii] = 0;
          S.cellId[ii] = 0;
          S.spark[ii] = 0;
          S.jolly[ii] = 0;
        }
      }
      // riga fatta solo di duri: resta piena, si chiude al prossimo giro
      if (left === COLS) stillFull.push(rows[q]);
    }
    reindex();
    paint();

    // 3b) ogni blocco scintilla chiuso apre un buco 3x3 con effetto bomba
    if (sparked.length) {
      await sparkBlast(sparked);
      if (S.gen !== g) return empty;
    }

    // 4) quello che stava sopra scende, pezzo per pezzo
    if (planSettle().length) {
      await sleep(80);
      if (S.gen !== g) return empty;
      await settleAnimated();
      if (S.gen !== g) return empty;
    }

    var sub = await resolveRows(chain + 1, (skip || []).concat(stillFull));
    var out = {
      rows: clean + sub.rows,
      runMax: Math.max(clean, sub.runMax),
      passes: 1 + sub.passes
    };

    if (chain === 0) {
      S.combo = out.runMax;
      updateCombo();
    }
    return out;
  }

  /* ---------------- punteggio / livelli / scintille ---------------- */
  function addScore(n) {
    if (!n) return;
    S.score += n;
    var rec = recKey();
    if (S.score > S[rec]) {
      // il record si aggiorna subito, quindi va ricordato com'era PRIMA:
      // serve al badge "nuovo record" e alla distanza a fine partita
      if (!S.beatRecord) {
        S.beatRecord = true;
        S.prevRecord = S[rec];
        // il traguardo del record si festeggia in grande, una volta sola
        fx.banner('RECORD', 'BATTUTO', '#f2c94c');
      }
      S[rec] = S.score;
      saveStore();
      updateBest();
    }
    updateScore();
    // ogni 1000 punti si guadagna un blocco scintilla per la tavola
    while (S.score >= S.nextSpark) {
      S.pendingSpark++;
      S.nextSpark += SPARK_EVERY;
    }
    // il livello sale a soglie di punti, non a turni
    var lv = levelFor(S.score);
    if (lv > S.level) levelUp(lv);
    // le missioni del giorno crescono con la partita migliore di oggi
    missionHit('points', S.score, true);
  }

  /* blocco speciale: dentro una riga nuova ogni tanto arriva il JOLLY. Deve
     essere un pezzo da UN blocco, altrimenti trascinarlo romperebbe la regola
     "il pezzo cade intero"; se la riga non ha pezzi singoli, l'ultimo blocco di
     un pezzo si stacca apposta. */
  // il blocco arcobaleno passa sopra gli altri solo se non e' ghiacciato:
  // il ghiaccio (hp 2) lo riporta alle regole normali
  function freeJolly(i) {
    return S.jolly[i] === 1 && (S.hp[i] | 0) < 2;
  }

  // il blocco bussola segue il percorso libero in quattro direzioni, solo nel
  // vuoto, poi cade come gli altri blocchi; da ghiacciato vale come un
  // blocco normale
  function freeRoam(i) {
    return S.jolly[i] === 2 && (S.hp[i] | 0) < 2;
  }

  // codice salvato nella tavola per un tipo di blocco speciale
  function specialCode(kind) {
    return kind === 'jolly' ? 1 : kind === 'roam' ? 2 : 0;
  }

  function markSpecial(parts) {
    if (!parts.length || Math.random() > SPECIAL_CHANCE) return;
    var singles = [];
    var i;
    for (i = 0; i < parts.length; i++) if (parts[i].len === 1) singles.push(i);
    var at = -1;
    if (singles.length) {
      at = singles[(Math.random() * singles.length) | 0];
    } else {
      var pick = (Math.random() * parts.length) | 0;
      var p = parts[pick];
      if (p.len < 2) return;
      var tail = { col: p.col + p.len - 1, len: 1, color: p.color, hard: false };
      p.len -= 1;
      parts.splice(pick + 1, 0, tail);
      at = pick + 1;
    }
    parts[at].special = SPECIAL_KINDS[(Math.random() * SPECIAL_KINDS.length) | 0];
  }

  // mette in tavola un blocco scintilla appoggiato a qualcosa (mai a mezz'aria).
  // Il blocco conta come un blocco normale per la riga, ma quando la riga si
  // chiude esplode: e' quello che sostituisce i vecchi bonus.
  function placeSpark() {
    var pool = [];
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var i = idx(r, c);
        if (S.cellColor[i]) continue;
        if (r === ROWS - 1 || S.cellColor[idx(r + 1, c)]) pool.push(i);
      }
    }
    if (!pool.length) {
      for (var j = 0; j < S.cellColor.length; j++) if (!S.cellColor[j]) pool.push(j);
    }
    if (!pool.length) return false;

    var at = pool[(Math.random() * pool.length) | 0];
    var pid = newPieceId();
    S.cellColor[at] = 1 + ((Math.random() * COLORS.length) | 0);
    S.hp[at] = 1;
    S.cellId[at] = pid;
    S.spark[at] = 1;
    // se il posto scelto era sospeso, scende subito: niente blocchi a mezz'aria
    settleAll();
    paint();

    var where = at;
    for (var q = 0; q < S.cellId.length; q++) {
      if (S.cellId[q] === pid) { where = q; break; }
    }

    var el = cells[where];
    el.classList.remove('spawn');
    void el.offsetWidth;
    el.classList.add('spawn');
    setTimeout(function () { el.classList.remove('spawn'); }, 900);

    var rc = el.getBoundingClientRect();
    var x = rc.left + rc.width / 2;
    var y = rc.top + rc.height / 2;
    fx.ring(x, y, '#f2c63f', 150, 620, 0, 8);
    fx.emit(x, y, '#ffe27a', 14, 0.9);
    sfxSparkIn();
    return true;
  }

  // le scintille guadagnate entrano a fine turno, mai a meta' di uno scoppio
  // (finirebbero dentro una riga che sta per sparire)
  function flushSpark() {
    if (S.over || !S.pendingSpark) return;
    var n = 0;
    while (S.pendingSpark > 0) {
      S.pendingSpark--;
      if (placeSpark()) n++;
    }
    if (n) showToast('BLOCCO SCINTILLA: chiudi la riga, o doppio tocco per il botto');
  }

  // bomba del blocco scintilla: 3x3 intorno al blocco chiuso, con lampo,
  // raggiera e detriti che escono dal tabellone
  async function sparkBlast(list) {
    // piu' scintille scoppiano nello stesso turno, piu' il botto e' grosso:
    // onde d'urto piu' larghe, lampo, raggi, tavola che pulsa e schermo che trema
    var col = '#f2c63f';
    var many = Math.min(Math.max(list.length, 1), 5);
    var hit = {};
    for (var k = 0; k < list.length; k++) {
      var r = Math.floor(list[k] / COLS);
      var c = list[k] % COLS;
      for (var rr = r - 1; rr <= r + 1; rr++) {
        for (var cc = c - 1; cc <= c + 1; cc++) {
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
          var i = idx(rr, cc);
          if (S.cellColor[i]) hit[i] = 1;
        }
      }
      var rect = cells[list[k]].getBoundingClientRect();
      var x = rect.left + rect.width / 2;
      var y = rect.top + rect.height / 2;
      var far = Math.max(window.innerWidth, window.innerHeight);
      for (var wv = 0; wv < many; wv++) {
        fx.ring(x, y, wv ? '#fffdf0' : col, far * (0.8 + wv * 0.12), 620 + wv * 90, wv * 70, 14 - wv * 3);
      }
    }
    if (many > 1) {
      // onda d'urto comune dal centro della tavola
      var br = boardEl.getBoundingClientRect();
      var bx = br.left + br.width / 2;
      var by = br.top + br.height / 2;
      var reach = Math.max(window.innerWidth, window.innerHeight);
      fx.ring(bx, by, col, reach * (1.0 + many * 0.12), 780, 0, 10 + many * 5);
      fx.ring(bx, by, '#fffdf0', reach * 0.55, 520, 90, 6);
    }
    fx.flash(2 + (many - 1) * 1.4, col);
    fx.rays(col);
    punchBoard(col, many);
    shake(3 + (many - 1) * 3);
    sfxSparkBoom(many);

    var n = 0;
    for (var key in hit) {
      if (!Object.prototype.hasOwnProperty.call(hit, key)) continue;
      var ci = Number(key);
      burst(ci, COLORS[S.cellColor[ci] - 1], n * 26, 2);
      S.cellColor[ci] = 0;
      S.hp[ci] = 0;
      S.cellId[ci] = 0;
      S.spark[ci] = 0;
      S.jolly[ci] = 0;
      n++;
    }
    reindex();
    paint();
    if (n) addScore(40 + n * 10);
    S.sparksDone += list.length;
    missionHit('spark', list.length, false);
    popScore(many > 1 ? 'MEGA BOMBA' : 'BOMBA', many > 1 ? 4 : 3);
    await sleep(Math.round(T.burst * 0.6));
  }

  function boardEmpty() {
    for (var i = 0; i < S.cellColor.length; i++) if (S.cellColor[i]) return false;
    return true;
  }

  // TAVOLA PULITA: momento speciale, punti e (in ATTACCO) secondi in regalo.
  // Poi arrivano comunque le due righe nuove, cosi' la partita continua.
  function perfectClear() {
    S.tot.perfect = (S.tot.perfect | 0) + 1;
    addScore(PERFECT_SCORE);
    addTimeSecs(PERFECT_TIME);
    saveStore();
    // prima le medaglie (che possono far comparire il loro banner), poi il
    // banner del PERFECT resta quello che si vede
    checkMedals();
    fx.banner('PERFECT', 'TAVOLA PULITA', '#7fe0c0');
    fx.rays('#7fe0c0');
    punchBoard('#7fe0c0', 3);
    shake(4);
    sfxBonus();
    popScore('PERFECT +' + PERFECT_SCORE, 4);
    checkMedals();
  }

  /* doppio tocco su un blocco scintilla: scoppia dove si trova, senza
     aspettare che la riga si chiuda. Consuma il blocco, quindi non e' un
     bottone infinito: e' la stessa bomba, solo guidata a mano. */
  var sparkTap = { i: -1, at: 0 };

  function tapSpark(i) {
    if (S.over || S.busy || !S.spark[i]) return;
    var now = Date.now();
    if (sparkTap.i === i && now - sparkTap.at < 360) {
      sparkTap.i = -1;
      sparkTap.at = 0;
      detonateSpark(i);
      return;
    }
    sparkTap.i = i;
    sparkTap.at = now;
    // primo tocco: il blocco si accende un attimo, cosi' si capisce che ha
    // risposto e che il secondo tocco e' quello che conta
    var el = cells[i];
    el.classList.remove('tap1');
    void el.offsetWidth;
    el.classList.add('tap1');
    setTimeout(function () { el.classList.remove('tap1'); }, 380);
    if (!S.sparkTip) {
      S.sparkTip = true;
      saveStore();
      showToast('DOPPIO TOCCO sul blocco scintilla: scoppia subito');
    }
  }

  async function detonateSpark(i) {
    if (S.over || S.busy || !S.spark[i]) return;
    var g = S.gen;
    S.busy = true;

    // la bomba fa il suo botto (3x3, punti, lampo, tremolio)
    await sparkBlast([i]);
    if (S.gen !== g) return;

    await settleAnimated();
    if (S.gen !== g) return;
    await resolveRows(0);
    if (S.gen !== g) return;

    // tavola svuotata dalla bomba: momento speciale e due righe subito
    if (boardEmpty()) {
      perfectClear();
      await addRisingRowAnimated();
      await sleep(90);
      await addRisingRowAnimated();
      if (S.gen !== g) return;
    }

    S.busy = false;
    flushSpark();
    renderPowers();
    saveGame();
    ensurePlayable();
  }

  /* ---------------- riga che sale dal basso ---------------- */
  // tutte le disposizioni di buchi valide per una riga, divise in due elenchi:
  // senza buchi larghi un blocco e con un buco largo uno solo (pochi, perche'
  // un buco da uno lo riempie solo un pezzo da un blocco)
  var ROW_MASKS = (function () {
    var out = { plain: {}, single: {} };
    for (var g = 0; g <= COLS; g++) {
      out.plain[g] = [];
      out.single[g] = [];
    }
    for (var m = 0; m < (1 << COLS); m++) {
      var gaps = 0, run = 0, one = 0, blocks = 0;
      for (var c = 0; c <= COLS; c++) {
        if (c < COLS && ((m >> c) & 1)) {
          gaps++;
          if (run) {
            if (run === 1) one++;
            blocks += run;
            run = 0;
          }
        } else if (c < COLS) {
          run++;
        } else if (run) {
          if (run === 1) one++;
          blocks += run;
        }
      }
      if (!blocks || one > 1) continue;
      if (gaps < 2 || gaps > 6) continue;
      (one ? out.single : out.plain)[gaps].push(m);
    }
    return out;
  })();

  // difficolta' effettiva: parte da quella scelta e si stringe con i livelli
  function rowProfile() {
    // la difficolta' non si sceglie piu': il profilo e' sempre NORMALE
    var base = DIFFS[1];
    var lv = Math.max(0, Math.min(RAMP.maxLv, S.level | 0) - 1);
    var shrink = Math.ceil(lv / 2);
    var lo = Math.max(2, base.gaps[0] - shrink);
    var hi = Math.max(lo, base.gaps[1] - shrink);
    return {
      gaps: [lo, hi],
      hard: Math.min(RAMP.hardCap, base.hard + lv * RAMP.hardStep),
      colors: Math.min(8, base.colors + (lv >= 3 ? 1 : 0))
    };
  }

  function makeRowParts(hardProb) {
    var g = rowProfile();
    var wanted = g.gaps[0] + ((Math.random() * (g.gaps[1] - g.gaps[0] + 1)) | 0);
    var list = (Math.random() < ONE_HOLE_CHANCE ? ROW_MASKS.single : ROW_MASKS.plain)[wanted];
    if (!list || !list.length) list = ROW_MASKS.plain[wanted];
    var mask;
    if (list && list.length) {
      mask = list[(Math.random() * list.length) | 0];
    } else {
      mask = 1 << (1 + ((Math.random() * (COLS - 2)) | 0));
    }

    var hpChance = hardProb == null ? g.hard : hardProb;
    // in ATTACCO non esistono blocchi a due colpi (niente ghiaccio): si gioca
    // solo contro l'orologio, ogni blocco cade con un colpo solo
    if (timedMode()) hpChance = 0;
    var parts = [];
    // se la riga ha gia' un buco largo uno, il pezzo da 1 e' gia' in arrivo
    var usedSingle = false;
    var maskRun = 0;
    for (var s = 0; s <= COLS; s++) {
      if (s < COLS && !((mask >> s) & 1)) {
        maskRun++;
      } else {
        if (maskRun === 1) usedSingle = true;
        maskRun = 0;
      }
    }
    var c = 0;
    while (c < COLS) {
      if ((mask >> c) & 1) { c++; continue; }
      var start = c;
      while (c < COLS && !((mask >> c) & 1)) c++;
      var len = c - start;
      var p = 0;
      while (p < len) {
        var left = len - p;
        var take;
        if (left <= MAX_PIECE) {
          take = left;
          // capita che si stacchi un blocco solo in coda: serve per i buchi
          // larghi un blocco, ma non in ogni riga
          if (!usedSingle && left >= 3 && Math.random() < SINGLE_CHANCE) {
            take = left - 1;
            usedSingle = true;
          }
        } else {
          take = 2 + ((Math.random() * 3) | 0);     // 2, 3 o 4
          if (left - take === 1) take = left - 2;   // niente singoli per caso
        }
        var nc = 1 + ((Math.random() * g.colors) | 0);
        var prev = parts.length ? parts[parts.length - 1] : null;
        // due pezzi vicini mai dello stesso colore: il confine si vede sempre
        if (prev && prev.col + prev.len === start + p && prev.color === nc) {
          nc = (nc % g.colors) + 1;
        }
        parts.push({ col: start + p, len: take, color: nc, hard: Math.random() < hpChance });
        p += take;
      }
    }
    return parts;
  }

  function topRowFull() {
    for (var c = 0; c < COLS; c++) {
      if (S.cellColor[idx(0, c)]) return true;
    }
    return false;
  }

  // salvataggio della scintilla: quando la pila arriva al soffitto non si
  // perde, la scintilla accesa brucia le DUE righe in alto e le DUE in basso.
  // In cima restano quattro righe libere e la partita continua.
  function sparkRescue() {
    if (S.over) return false;
    var at = -1;
    for (var i = 0; i < S.spark.length; i++) {
      if (S.spark[i]) { at = i; break; }
    }
    if (at < 0) return false;

    // blocchi che spariscono davvero (con il loro colore, per i detriti)
    var gone = [];
    function noteCell(r, c) {
      var ci = idx(r, c);
      if (S.cellColor[ci]) gone.push({ i: ci, c: S.cellColor[ci] });
    }
    for (var c0 = 0; c0 < COLS; c0++) {
      noteCell(0, c0); noteCell(1, c0);
      noteCell(ROWS - 2, c0); noteCell(ROWS - 1, c0);
    }

    // la scintilla si consuma
    S.spark[at] = 0;

    // righe 2..ROWS-3 scendono di due: sopra restano quattro righe vuote
    for (var r = ROWS - 3; r >= 2; r--) {
      for (var c2 = 0; c2 < COLS; c2++) {
        var from = idx(r, c2);
        var to = idx(r + 2, c2);
        S.cellColor[to] = S.cellColor[from];
        S.hp[to] = S.hp[from];
        S.cellId[to] = S.cellId[from];
        S.spark[to] = S.spark[from];
        S.jolly[to] = S.jolly[from];
      }
    }
    for (var rr = 0; rr < 4; rr++) {
      for (var cc = 0; cc < COLS; cc++) {
        var ci2 = idx(rr, cc);
        S.cellColor[ci2] = 0;
        S.hp[ci2] = 0;
        S.cellId[ci2] = 0;
        S.spark[ci2] = 0;
        S.jolly[ci2] = 0;
      }
    }
    reindex();
    paint();

    // il lampo copre lo scatto della tavola: si vede solo il botto
    fx.flash(3, '#f2c63f');
    fx.rays('#f2c63f');
    punchBoard('#f2c63f', 3);
    shake(6);
    sfxSparkBoom(3);
    for (var g = 0; g < gone.length; g++) {
      burst(gone[g].i, COLORS[gone[g].c - 1], g * 12, 2);
    }
    popScore('SALVATA!', 3);
    showToast('SCINTILLA! -4 righe: la partita continua');
    saveGame();
    return true;
  }

  function pushStackUp() {
    if (topRowFull() && !sparkRescue()) { gameOver(); return false; }
    for (var r = 0; r < ROWS - 1; r++) {
      for (var c2 = 0; c2 < COLS; c2++) {
        S.cellColor[idx(r, c2)] = S.cellColor[idx(r + 1, c2)];
        S.hp[idx(r, c2)] = S.hp[idx(r + 1, c2)];
        S.cellId[idx(r, c2)] = S.cellId[idx(r + 1, c2)];
        S.spark[idx(r, c2)] = S.spark[idx(r + 1, c2)];
        S.jolly[idx(r, c2)] = S.jolly[idx(r + 1, c2)];
      }
    }
    for (var c3 = 0; c3 < COLS; c3++) {
      S.cellColor[idx(ROWS - 1, c3)] = 0;
      S.hp[idx(ROWS - 1, c3)] = 0;
      S.cellId[idx(ROWS - 1, c3)] = 0;
      S.spark[idx(ROWS - 1, c3)] = 0;
      S.jolly[idx(ROWS - 1, c3)] = 0;
    }
    reindex();
    return true;
  }

  // versione senza animazione, usata solo per preparare la partita
  function addRisingRow(hardProb) {
    if (!pushStackUp()) return false;

    var parts = makeRowParts(hardProb);
    markSpecial(parts);
    var added = [];
    for (var n = 0; n < parts.length; n++) {
      var p = parts[n];
      var pid = newPieceId();
      for (var j = 0; j < p.len; j++) {
        var ci = idx(ROWS - 1, p.col + j);
        S.cellColor[ci] = p.color;
        S.hp[ci] = p.hard ? 2 : 1;
        S.cellId[ci] = pid;
        S.jolly[ci] = specialCode(p.special);
        added.push(ci);
      }
    }
    reindex();
    paint();
    for (var a = 0; a < added.length; a++) {
      var el = cells[added[a]];
      el.classList.add('rise');
      (function (node) { setTimeout(function () { node.classList.remove('rise'); }, 460); })(el);
    }
    sfxRise();
    return true;
  }

  // la pila sale di una riga e la riga nuova entra da sotto: si vede tutto
  async function addRisingRowAnimated() {
    if (topRowFull() && !sparkRescue()) { gameOver(); return false; }

    var parts = makeRowParts();
    markSpecial(parts);
    var stepY = cells[0].getBoundingClientRect().height + GAP;
    var last = cellRel(idx(ROWS - 1, 0));
    var belowY = last.y + last.h + GAP;

    // la riga nuova entra da sotto
    var enters = [];
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      for (var j = 0; j < part.len; j++) {
        var toI = idx(ROWS - 1, part.col + j);
        var toRect = cellRel(toI);
        enters.push({
          to: toI,
          fromRect: { x: toRect.x, y: belowY, w: toRect.w, h: toRect.h },
          color: part.color,
          hp: part.hard ? 2 : 1,
          jl: j > 0,
          jr: j < part.len - 1
        });
      }
    }

    // la pila sale con UNA sola trasformazione della griglia: fluida anche
    // con ottanta blocchi a schermo. Si usa una animazione dichiarativa
    // (Web Animations) perche' parte sempre: la transizione CSS a mano su
    // alcuni browser non viene applicata e la pila restava ferma.
    var riseEase = 'cubic-bezier(.4,.05,.3,1)';
    var riseAnim = null;
    if (gridEl.animate) {
      try {
        riseAnim = gridEl.animate(
          [{ transform: 'translateY(0px)' }, { transform: 'translateY(' + (-stepY) + 'px)' }],
          { duration: T.rise, easing: riseEase, fill: 'forwards' }
        );
      } catch (e) { riseAnim = null; }
    }
    if (!riseAnim) {
      gridEl.style.transition = 'transform ' + T.rise + 'ms ' + riseEase;
      void gridEl.offsetWidth;
      gridEl.style.transform = 'translateY(' + (-stepY) + 'px)';
    }
    sfxRise();
    await fly(enters, T.rise, riseEase);

    // aggiorna lo stato: pila in alto + riga nuova in fondo, griglia a zero.
    // La consegna e' istantanea: la griglia era gia' salita di una riga, qui
    // cambiano solo i dati, quindi nessun blocco deve accendersi/spegnersi.
    instant(function () {
      for (var r2 = 0; r2 < ROWS - 1; r2++) {
        for (var c2 = 0; c2 < COLS; c2++) {
          S.cellColor[idx(r2, c2)] = S.cellColor[idx(r2 + 1, c2)];
          S.hp[idx(r2, c2)] = S.hp[idx(r2 + 1, c2)];
          S.cellId[idx(r2, c2)] = S.cellId[idx(r2 + 1, c2)];
          S.spark[idx(r2, c2)] = S.spark[idx(r2 + 1, c2)];
          S.jolly[idx(r2, c2)] = S.jolly[idx(r2 + 1, c2)];
        }
      }
      for (var c3 = 0; c3 < COLS; c3++) {
        S.cellColor[idx(ROWS - 1, c3)] = 0;
        S.hp[idx(ROWS - 1, c3)] = 0;
        S.cellId[idx(ROWS - 1, c3)] = 0;
        S.spark[idx(ROWS - 1, c3)] = 0;
        S.jolly[idx(ROWS - 1, c3)] = 0;
      }
      for (var p2 = 0; p2 < parts.length; p2++) {
        var part2 = parts[p2];
        var pid2 = newPieceId();
        for (var j2 = 0; j2 < part2.len; j2++) {
          var ci2 = idx(ROWS - 1, part2.col + j2);
          S.cellColor[ci2] = part2.color;
          S.hp[ci2] = part2.hard ? 2 : 1;
          S.cellId[ci2] = pid2;
          S.jolly[ci2] = specialCode(part2.special);
        }
      }
      // l'animazione deve essere tolta prima di rimettere la griglia a zero,
      // altrimenti con fill 'forwards' continuerebbe a tenere la pila in alto
      if (riseAnim) { try { riseAnim.cancel(); } catch (e) {} }
      gridEl.style.transition = 'none';
      gridEl.style.transform = 'none';
      reindex();
      paint();
    });

    // niente blocchi sospesi: chi ha il vuoto sotto scende subito
    if (planSettle().length) {
      await sleep(120);
      await settleAnimated();
    }
    return true;
  }

  /* ---------------- turno ---------------- */
  function hasAnyMove() {
    for (var i = 0; i < S.bars.length; i++) {
      var b = S.bars[i];
      if (b.col > 0 && !S.cellColor[idx(b.row, b.col - 1)]) return true;
      if (b.col + b.len < COLS && !S.cellColor[idx(b.row, b.col + b.len)]) return true;
      // la bussola segue il percorso libero nelle quattro direzioni
      if (freeRoam(idx(b.row, b.col)) && b.len === 1) {
        var rsearch = roamSearch(b);
        for (var rkey in rsearch.dist) {
          var rci = Number(rkey);
          if (rci === rsearch.start) continue;
          if (roamDrop(b, Math.floor(rci / COLS), rci % COLS)) return true;
        }
      }
    }
    return false;
  }

  async function ensurePlayable() {
    if (S.over) return;
    var g = S.gen;
    S.busy = true;

    var guard = 0;
    while (!S.over && !hasAnyMove() && guard++ < 3) {
      if (!(await addRisingRowAnimated())) { S.busy = false; return; }
      await resolveRows(0);
      if (S.gen !== g) return;
    }
    S.busy = false;
    flushSpark();
    renderPowers();
    saveGame();

    if (S.over || hasAnyMove()) return;
    var anyPower = 0;
    for (var kp = 0; kp < PW_KEYS.length; kp++) anyPower += S.powers[PW_KEYS[kp]] || 0;
    if (anyPower > 0) {
      showToast('Nessuna mossa: usa un BONUS');
      return;
    }
    gameOver();
  }

  // dopo che il pezzo si e' spostato: gravita', righe chiuse, riga nuova, turno
  async function finishMove(g) {
    // 2) i pezzi rimasti sul vuoto cadono interi, anche a catena
    if (planSettle().length) await sleep(T.land);
    if (S.gen !== g) return false;
    await settleAnimated();
    if (S.gen !== g) return false;
    await sleep(110);
    if (S.gen !== g) return false;

    // 3) righe chiuse dalla mossa
    await resolveRows(0);
    if (S.gen !== g) return false;
    await sleep(80);
    if (S.gen !== g) return false;

    // 4) entra la riga nuova e spinge tutto in alto. Con PAUSA RIGHE attiva
    //    la pila sta ferma; se la tavola era vuota: momento speciale e due righe
    var emptyNow = boardEmpty();
    if (emptyNow) perfectClear();
    if (S.hold > 0) {
      S.hold = Math.max(0, S.hold - 1);
      renderHold();
      showToast(S.hold ? 'PAUSA RIGHE: ' + S.hold + ' turni' : 'PAUSA RIGHE finita');
    } else if (emptyNow) {
      await addRisingRowAnimated();
      await sleep(90);
      if (!(await addRisingRowAnimated())) { S.busy = false; return true; }
      showToast('TAVOLA PULITA! +2 righe');
    } else if (!(await addRisingRowAnimated())) {
      S.busy = false;
      return true;
    }

    var res = await resolveRows(0);
    if (S.gen !== g) return false;
    if (!res.rows) {
      S.combo = 0;
      updateCombo();
    }

    paint();
    checkDead();
    S.busy = false;
    S.turn++;
    flushSpark();
    saveGame();
    ensurePlayable();
    return true;
  }

  async function commitMove(bar, targetCol, targetRow) {
    if (S.over) return false;
    // BUSSOLA: segue il percorso libero nelle quattro direzioni, solo
    // attraverso il vuoto. Non passa sopra gli altri blocchi; arrivata alla
    // cella scelta cade nel vuoto sotto di lei, come ogni altro blocco.
    if (freeRoam(idx(bar.row, bar.col)) && bar.len === 1) {
      var land = roamDrop(bar, targetRow == null ? bar.row : targetRow, targetCol);
      if (!land) { S.busy = false; clearFollow(); return false; }
      S.busy = true;
      var gR = S.gen;
      instant(function () {
        var from = idx(bar.row, bar.col);
        var to = idx(land.row, land.col);
        S.cellColor[to] = S.cellColor[from];
        S.hp[to] = S.hp[from];
        S.cellId[to] = S.cellId[from];
        S.spark[to] = S.spark[from];
        S.jolly[to] = S.jolly[from];
        S.cellColor[from] = 0;
        S.hp[from] = 0;
        S.cellId[from] = 0;
        S.spark[from] = 0;
        S.jolly[from] = 0;
        reindex();
        paint();
      });
      sfxSlide();
      return await finishMove(gR);
    }
    // SCIVOLAMENTO: il pezzo trascina i pezzi interi che stanno sopra di lui.
    // Ogni riga e' indipendente: chi trova un ostacolo si ferma, il pezzo
    // scelto continua con lo spazio della sua riga.
    // l'arcobaleno salta sopra gli altri: nessun limite e nessun pezzo da
    // trascinare, atterra nel buco libero piu' vicino
    var jump = freeJolly(idx(bar.row, bar.col)) && bar.len === 1;
    var rows = jump ? [] : slideRows(bar);
    var own = rowRoom({ row: bar.row, bars: [bar] });
    if (jump) {
      targetCol = jollyLand(bar, targetCol);
    } else {
      if (targetCol < bar.col - own.left) targetCol = bar.col - own.left;
      if (targetCol > bar.col + own.right) targetCol = bar.col + own.right;
    }
    if (targetCol < 0) targetCol = 0;
    if (targetCol > COLS - bar.len) targetCol = COLS - bar.len;
    // lasciato dov'era: nessuna mossa, nessun turno
    if (targetCol === bar.col) { S.busy = false; clearFollow(); return false; }
    S.busy = true;
    var g = S.gen;
    var d = targetCol - bar.col;

    // la catena: ogni riga parte dalla distanza della riga sotto e si ferma al
    // suo spazio. Chi e' fermo resta dov'e' e ferma anche chi sta sopra.
    var moveBars = [{ bar: bar, shift: d }];
    var sh = d;
    for (var mq = 0; mq < rows.length; mq++) {
      var room = rowRoom(rows[mq]);
      sh = sh < -room.left ? -room.left : sh > room.right ? room.right : sh;
      if (!sh) continue;
      for (var mb = 0; mb < rows[mq].bars.length; mb++) {
        moveBars.push({ bar: rows[mq].bars[mb], shift: sh });
      }
    }

    var moving = {};
    var bq, kq;
    for (bq = 0; bq < moveBars.length; bq++) {
      for (kq = 0; kq < moveBars[bq].bar.len; kq++) {
        moving[idx(moveBars[bq].bar.row, moveBars[bq].bar.col + kq)] = 1;
      }
    }
    // ogni destinazione deve essere libera (o lasciata libera da uno del gruppo)
    for (bq = 0; bq < moveBars.length; bq++) {
      var sh = moveBars[bq].shift;
      for (kq = 0; kq < moveBars[bq].bar.len; kq++) {
        var dz = idx(moveBars[bq].bar.row, moveBars[bq].bar.col + sh + kq);
        if (S.cellColor[dz] && !moving[dz]) {
          S.busy = false;
          clearFollow();
          sfxBad();
          showToast('Casella occupata');
          return false;
        }
      }
    }

    // 1) pezzo e gruppo si spostano insieme. Lo stato cambia senza fade: erano
    //    gia' li' sotto la mano (la copia trascinata e i blocchi spostati dal vivo).
    instant(function () {
      var items = [];
      for (var b1 = 0; b1 < moveBars.length; b1++) {
        var bb = moveBars[b1].bar;
        var sh1 = moveBars[b1].shift;
        for (var k1 = 0; k1 < bb.len; k1++) {
          var src = idx(bb.row, bb.col + k1);
          items.push({
            from: src, to: idx(bb.row, bb.col + sh1 + k1),
            color: S.cellColor[src], hp: S.hp[src], id: S.cellId[src],
            sp: S.spark[src], jy: S.jolly[src]
          });
        }
      }
      for (var i1 = 0; i1 < items.length; i1++) {
        var f1 = items[i1].from;
        S.cellColor[f1] = 0;
        S.hp[f1] = 0;
        S.cellId[f1] = 0;
        S.spark[f1] = 0;
        S.jolly[f1] = 0;
      }
      for (var i2 = 0; i2 < items.length; i2++) {
        var t1 = items[i2].to;
        S.cellColor[t1] = items[i2].color;
        S.hp[t1] = items[i2].hp;
        S.cellId[t1] = items[i2].id;
        S.spark[t1] = items[i2].sp;
        S.jolly[t1] = items[i2].jy;
      }
      clearFollow();
      reindex();
      paint();
    });
    sfxSlide();
    return await finishMove(g);
  }

  /* ---------------- bonus (martello e razzo) ---------------- */
  // un bonus per ogni cambio di livello, scelto tra i quattro del portachiavi
  function grantBonus(silent) {
    if (S.over) return '';
    var k = PW_KEYS[(Math.random() * PW_KEYS.length) | 0];
    // al massimo 9 per tipo: se uno e' pieno si passa a un altro
    if (S.powers[k] >= MAX_POWER) {
      for (var i = 1; i <= PW_KEYS.length; i++) {
        var alt = PW_KEYS[(PW_KEYS.indexOf(k) + i) % PW_KEYS.length];
        if (S.powers[alt] < MAX_POWER) { k = alt; break; }
      }
    }
    S.powers[k] = clampPower(S.powers[k] + 1);
    saveStore();
    renderPowers();
    sfxBonus();
    celebrateBonus(k);
    if (!silent) showToast('BONUS: ' + PW_LABEL[k]);
    return PW_LABEL[k];
  }

  // bonus scelto (missioni del giorno): stessa resa di grantBonus ma con il
  // tipo deciso prima
  function awardBonus(k) {
    if (S.powers[k] >= MAX_POWER) {
      var free = null;
      for (var i = 0; i < PW_KEYS.length; i++) {
        if (S.powers[PW_KEYS[i]] < MAX_POWER) { free = PW_KEYS[i]; break; }
      }
      if (!free) return '';
      k = free;
    }
    S.powers[k] = clampPower(S.powers[k] + 1);
    renderPowers();
    sfxBonus();
    celebrateBonus(k);
    return PW_LABEL[k];
  }

  // bonus appena vinto: alone dorato sul tasto e scintille
  var lastCelebrate = 0;
  function celebrateBonus(k) {
    var now = Date.now();
    if (now - lastCelebrate < 900) return;
    lastCelebrate = now;
    for (var p = 0; p < powerEls.length; p++) {
      var el = powerEls[p];
      if (el.dataset.pw !== k) continue;
      var r = el.getBoundingClientRect();
      var x = r.left + r.width / 2;
      var y = r.top + r.height / 2;
      fx.emit(x, y, '#ffd76a', 16, 1.1);
      fx.ring(x, y, '#e9a72a', Math.max(160, r.width * 2.2), 620, 0, 7);
      el.classList.remove('got');
      void el.offsetWidth;
      el.classList.add('got');
      (function (node) {
        setTimeout(function () { node.classList.remove('got'); }, 900);
      })(el);
    }
  }

  // il blocco scelto con la MANO si segna con un contorno: qui si toglie
  function clearHandPick() {
    if (S.handAt >= 0 && cells[S.handAt]) cells[S.handAt].classList.remove('hand-pick');
    S.handAt = -1;
  }

  function arm(k) {
    if (S.over || S.busy) return;
    if (!S.powers[k]) {
      sfxBad();
      showToast('Nessun ' + PW_LABEL[k] + ': si guadagna a ogni livello');
      return;
    }
    // PAUSA RIGHE non ha un bersaglio: si attiva e basta
    if (k === 'hold') { useHold(); return; }
    if (S.armed === k) {
      S.armed = null;
      clearHandPick();
      document.body.classList.toggle('targeting', false);
      renderPowers();
      return;
    }
    clearHandPick();
    S.armed = k;
    document.body.classList.toggle('targeting', true);
    renderPowers();
    showToast(k === 'hand' ? 'Tocca il blocco da spostare' : 'Tocca un blocco: ' + PW_LABEL[k]);
  }

  // PAUSA RIGHE: per tre turni la pila non sale
  function useHold() {
    if (!S.powers.hold || S.over || S.busy) return;
    S.powers.hold = clampPower(S.powers.hold - 1);
    S.hold = HOLD_TURNS;
    S.armed = null;
    document.body.classList.remove('targeting');
    saveStore();
    renderPowers();
    renderHold();
    sfxPower('hold');
    showToast('PAUSA RIGHE: ' + HOLD_TURNS + ' turni senza salita');
  }

  /* MANO: due tocchi. Il primo sceglie un blocco, il secondo una casella vuota
     (in qualsiasi riga). Il blocco si sposta di uno solo: la pila resta com'era,
     poi gravita' e scoppi fanno il resto. */
  async function useHand(r, c) {
    var to = idx(r, c);
    if (S.handAt < 0) {
      if (!S.cellColor[to]) { sfxBad(); showToast('Prima tocca un blocco pieno'); return; }
      S.handAt = to;
      cells[to].classList.add('hand-pick');
      showToast('Ora tocca una casella vuota');
      return;
    }
    var from = S.handAt;
    cells[from].classList.remove('hand-pick');
    if (from === to) { S.handAt = -1; return; }
    if (S.cellColor[to]) {
      // toccato un altro blocco: cambia la scelta invece di sbagliare
      S.handAt = to;
      cells[to].classList.add('hand-pick');
      showToast('Blocco scelto: ora tocca un buco vuoto');
      return;
    }

    var g = S.gen;
    var color = S.cellColor[from];
    var hp = S.hp[from];
    var id = S.cellId[from];
    var sp = S.spark[from];
    var jy = S.jolly[from];

    S.powers.hand = clampPower(S.powers.hand - 1);
    S.tot.powers = (S.tot.powers | 0) + 1;
    saveStore();
    S.handAt = -1;
    S.armed = null;
    S.busy = true;
    document.body.classList.remove('targeting');
    renderPowers();
    sfxPower('hand');

    S.cellColor[from] = 0; S.hp[from] = 0; S.cellId[from] = 0;
    S.spark[from] = 0; S.jolly[from] = 0;
    S.cellColor[to] = color; S.hp[to] = hp; S.cellId[to] = id;
    S.spark[to] = sp; S.jolly[to] = jy;
    reindex();
    paint();
    var rr = cells[to].getBoundingClientRect();
    fx.ring(rr.left + rr.width / 2, rr.top + rr.height / 2, COLORS[color - 1], 120, 460, 0, 6);

    await sleep(160);
    if (S.gen !== g) return;
    await settleAnimated();
    if (S.gen !== g) return;
    await resolveRows(0);
    if (S.gen !== g) return;

    S.busy = false;
    flushSpark();
    saveGame();
    ensurePlayable();
  }

  async function usePower(kind, r, c) {
    if (!S.powers[kind] || S.over || S.busy) return;
    if (kind === 'hand') { await useHand(r, c); return; }
    if (kind === 'hold') { useHold(); return; }
    var g = S.gen;
    var ids = {};
    var any = false;
    var sparked = [];

    if (kind === 'hammer') {
      var id0 = S.cellBar[idx(r, c)];
      if (id0 !== -1) { ids[id0] = true; any = true; }
    } else {
      for (var k = 0; k < COLS; k++) {
        var idr = S.cellBar[idx(r, k)];
        if (idr !== -1) { ids[idr] = true; any = true; }
      }
    }

    if (!any) { sfxBad(); showToast('Qui non c \u00e8 niente'); return; }

    S.powers[kind] = clampPower(S.powers[kind] - 1);
    S.tot.powers = (S.tot.powers | 0) + 1;
    saveStore();
    S.armed = null;
    S.busy = true;
    document.body.classList.remove('targeting');
    renderPowers();
    sfxPower(kind);

    var n = 0;
    for (var i = 0; i < S.cellColor.length; i++) {
      var idc = S.cellBar[i];
      if (idc === -1 || !ids[idc]) continue;
      // se il bonus distrugge un blocco scintilla, quello esplode lo stesso
      if (S.spark[i]) sparked.push(i);
      burst(i, COLORS[S.cellColor[i] - 1], n++);
      S.cellColor[i] = 0;
      S.hp[i] = 0;
      S.cellId[i] = 0;
      S.spark[i] = 0;
    }
    reindex();
    paint();
    addScore(20);
    sfxClear(2);

    await sleep(Math.round(T.burst * 0.55));
    if (S.gen !== g) return;

    if (sparked.length) {
      await sparkBlast(sparked);
      if (S.gen !== g) return;
    }

    await settleAnimated();
    if (S.gen !== g) return;

    await resolveRows(0);
    if (S.gen !== g) return;

    // tavola svuotata dal bonus: momento speciale e due righe subito
    if (boardEmpty()) {
      perfectClear();
      await addRisingRowAnimated();
      await sleep(90);
      await addRisingRowAnimated();
      if (S.gen !== g) return;
    }

    S.busy = false;
    flushSpark();
    saveGame();
    ensurePlayable();
  }

  /* ---------------- fine partita ---------------- */
  // si perde quando la riga nuova non entra piu'
  function checkDead() {
    return S.over;
  }

  // millisecondi in una forma corta: 45s, 1:20
  function fmtTime(ms) {
    var s = Math.round(Math.max(0, ms) / 1000);
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60);
    var ss = s % 60;
    return m + ':' + (ss < 10 ? '0' : '') + ss;
  }

  function gameOver(reason) {
    if (S.over) return;
    S.over = true;
    S.busy = false;
    S.armed = null;
    S.hold = 0;
    stopClock();
    document.body.classList.remove('targeting');
    renderPowers();
    renderTimer();
    renderHold();
    sfxOver();
    var timed = reason === 'time' && timedMode();
    var wasDaily = S.mode === 'daily';
    // record separati: classica, attacco e sfida non si rubano il primato.
    // Il primato PRIMA di questa partita serve al badge e alla distanza
    var isRecord = S.beatRecord && S.score > 0;
    var prevBest = S.prevRecord;
    var rkey = recKey();
    if (S.score > S[rkey]) { S[rkey] = S.score; saveStore(); }
    // sfida del giorno: obiettivo raggiunto -> un bonus in piu' nel portachiavi
    var dcfg = wasDaily ? dailyCfg() : null;
    var dailyWon = false;
    if (wasDaily) {
      dailyWon = S.score >= dcfg.target;
      if (dailyWon && !S.daily.won) {
        S.powers[dcfg.reward] = clampPower(S.powers[dcfg.reward] + 1);
        S.tot.dailyWon = (S.tot.dailyWon | 0) + 1;
        renderPowers();
      }
      S.daily.won = S.daily.won || dailyWon;
      S.daily.played = true;
      saveStore();
    }
    // la partita e' finita: niente piu' salvataggio da riprendere
    S.hasGame = false;
    clearGame();
    renderGoal();
    // storico: restano le ultime 10 partite, con i numeri che contano
    S.hist.unshift({
      m: S.mode, s: S.score, r: S.rows, k: S.sparksDone,
      c: S.bestCombo, l: S.level, t: Date.now()
    });
    if (S.hist.length > 10) S.hist.length = 10;
    S.tot.games++;
    S.tot.rows += S.rows;
    S.tot.score += S.score;
    S.tot.sparks += S.sparksDone;
    S.tot.combo = Math.max(S.tot.combo, S.bestCombo);
    S.tot.bestLevel = Math.max(S.tot.bestLevel | 0, S.level);
    S.tot.multi = Math.max(S.tot.multi | 0, S.maxRows | 0);
    if (!S.tot.modes) S.tot.modes = {};
    S.tot.modes[S.mode] = 1;
    saveStore();
    checkMedals();
    var recNow = S[rkey];
    showSheet(
      '<div class="menu-hero small">' + tilesRow() +
        '<h2 class="logo over">' + (timed ? 'TEMPO<span>SCADUTO</span>' : 'GAME<span>OVER</span>') + '</h2>' +
      '</div>' +
      '<div class="final">' + S.score + '</div>' +
      (isRecord
        ? '<div class="record-badge">&#9733; NUOVO RECORD</div>'
        : (recNow > 0 ? '<div class="record-gap">record ' + recNow +
            ' &middot; mancano ' + Math.max(0, recNow - S.score) + '</div>' : '')) +
      (wasDaily
        ? '<div class="daily-res ' + (dailyWon ? 'win' : '') + '">' +
            (dailyWon
              ? 'SFIDA VINTA &middot; +1 ' + PW_LABEL[dcfg.reward] + ' nel portachiavi'
              : 'OBIETTIVO ' + dcfg.target + ' &middot; mancano ' +
                Math.max(0, dcfg.target - S.score)) +
          '</div>'
        : '') +
      '<div class="stats six">' +
        stat('RIGHE', S.rows) +
        stat('COMBO', 'x' + S.bestCombo) +
        stat('SCINTILLE', S.sparksDone) +
        stat('MEDIA', S.turn ? Math.round(S.score / S.turn) : 0) +
        (timed ? stat('TEMPO', '+' + fmtTime(S.timeGained)) : '') +
        stat('LIVELLO', S.level) +
        stat('TURNI', S.turn) +
        (isRecord ? stat('PRECEDENTE', prevBest) : stat('RECORD', recNow)) +
      '</div>' +
      histBlock('PARTITE PRECEDENTI', 3, 1) +
      '<button class="btn primary big" data-act="new">' +
      '<svg class="pi btn-ico" aria-hidden="true"><use href="#i-play"/></svg>' +
      '<span class="btn-txt">NUOVA PARTITA<small>punteggio azzerato</small></span></button>' +
      '<button class="btn" data-act="menu">MENU</button>',
      'gameover'
    );
    // finita la sfida si torna alla modalita' normale: il menu non deve
    // proporre di nuovo la sfida (e' gia' stata giocata oggi)
    if (wasDaily) {
      S.mode = 'attack';
      S.time = 0;
      renderTimer();
      updateBest();
    }
  }

  function clearFx() {
    clearFollow();
    fx.clear();
    var nodes = boardEl.querySelectorAll('.fly, .burst');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
    }
    for (var j = 0; j < cells.length; j++) {
      cells[j].classList.remove('flying', 'wclear', 'rise', 'lifted', 'target-hint', 'ps', 'hand-pick');
    }
    var pops = document.querySelectorAll('.pop');
    for (var k = 0; k < pops.length; k++) {
      if (pops[k].parentNode) pops[k].parentNode.removeChild(pops[k]);
    }
    finishDragVisual();
  }

  function newGame() {
    // serie di giorni: al primo gioco di oggi cresce e regala bonus
    if (streakCheck()) {
      var prize = streakPrize();
      for (var sp = 0; sp < prize; sp++) awardBonus(randomPW());
      showToast('SERIE DI ' + S.streak.days + ' GIORNI: +' + prize + ' BONUS');
    }
    S.gen++;
    S.bars = [];
    S.cellBar.fill(-1);
    S.cellColor.fill(0);
    S.cellId.fill(0);
    S.nextId = 0;
    S.hp.fill(0);
    S.score = 0;
    S.combo = 0;
    S.bestCombo = 0;
    S.rows = 0;
    S.sparksDone = 0;
    S.timeGained = 0;
    S.spark.fill(0);
    S.jolly.fill(0);
    S.hold = 0;
    S.handAt = -1;
    S.maxRows = 0;
    S.nextSpark = SPARK_EVERY;
    S.pendingSpark = 0;
    S.over = false;
    S.busy = false;
    S.turn = 0;
    S.level = 1;
    // il portachiavi non si azzera: i bonus vinti restano per le partite dopo
    S.armed = null;
    sparkTap.i = -1;
    sparkTap.at = 0;
    S.hasGame = true;
    S.time = MODES[S.mode].time || 0;

    document.body.classList.remove('targeting');
    clearFx();

    paint();
    updateScore();
    updateBest();
    updateCombo();
    renderPowers();
    renderLevel();
    renderHold();
    hideSheet();
    startClock();
    renderTimer();

    // le prime due righe sono tutte di ghiaccio: si rompono in due colpi
    // (in ATTACCO makeRowParts non mette ghiaccio: restano blocchi normali)
    addRisingRow(1);
    addRisingRow(1);
    settleAll();
    paint();
    resolveRows(0);

    // niente punti regalati all'avvio
    S.score = 0;
    S.combo = 0;
    S.beatRecord = false;
    S.prevRecord = 0;
    S.level = 1;
    S.nextSpark = SPARK_EVERY;
    S.pendingSpark = 0;
    S.spark.fill(0);
    updateScore();
    updateCombo();
    renderPowers();
    renderLevel();
    paint();
    saveGame();
    ensurePlayable();
  }

  /* ---------------- effetti ---------------- */

  /* Sopra la tavola c'e' uno strato a schermo intero: un canvas per schegge
     e scintille, un lampo che copre tutto il telefono e una scritta gigante.
     Le onde d'urto arrivano ai bordi dello schermo e i detriti volano fuori
     dal tabellone: e' questo che fa sembrare "grosso" uno scoppio, anche di
     due o tre righe insieme. */
  var fx = (function () {
    var cv = $('fx');
    var cx = cv && cv.getContext ? cv.getContext('2d') : null;
    var flashEl = $('flash');
    var raysEl = $('rays');
    var bannerEl = $('banner');
    var parts = [];
    var rings = [];
    var beams = [];
    var W = 360;
    var H = 640;
    var dpr = 1;
    var raf = 0;
    var last = 0;
    var MAX_PARTS = 460;

    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth || 360;
      H = window.innerHeight || 640;
      if (!cv) return;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      cv.style.width = W + 'px';
      cv.style.height = H + 'px';
      if (cx) cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    size();
    window.addEventListener('resize', size);
    window.addEventListener('orientationchange', size);

    function clear() {
      parts.length = 0;
      rings.length = 0;
      beams.length = 0;
      if (cx) cx.clearRect(0, 0, W, H);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (bannerEl) { bannerEl.classList.remove('show'); bannerEl.innerHTML = ''; }
      if (flashEl) flashEl.classList.remove('on');
      if (raysEl) raysEl.classList.remove('on');
    }

    function run() {
      if (raf || !cx) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    }

    function step(now) {
      raf = 0;
      var dt = now - last;
      last = now;
      if (dt > 50) dt = 50;
      if (dt < 0) dt = 0;
      var s = dt / 1000;
      var i, k;
      if (cx) cx.clearRect(0, 0, W, H);

      // onde d'urto: cerchi che arrivano ai bordi dello schermo
      for (i = rings.length - 1; i >= 0; i--) {
        var g = rings[i];
        if (g.delay > 0) { g.delay -= dt; continue; }
        g.t += dt;
        k = Math.min(1, g.t / g.ttl);
        var rad = g.r0 + (g.r1 - g.r0) * (1 - Math.pow(1 - k, 2.2));
        var ga = (1 - k) * g.a;
        if (cx && ga > 0.01) {
          cx.save();
          cx.strokeStyle = g.color;
          cx.globalAlpha = ga;
          cx.lineWidth = Math.max(1, g.w * (1 - k * 0.8));
          cx.beginPath();
          cx.arc(g.x, g.y, rad, 0, Math.PI * 2);
          cx.stroke();
          cx.globalAlpha = ga * 0.32;
          cx.lineWidth = Math.max(1, g.w * 3.2 * (1 - k));
          cx.stroke();
          cx.restore();
        }
        if (k >= 1) rings.splice(i, 1);
      }

      // raggi orizzontali che attraversano tutto lo schermo
      for (i = beams.length - 1; i >= 0; i--) {
        var bm = beams[i];
        if (bm.delay > 0) { bm.delay -= dt; continue; }
        bm.t += dt;
        var bk = Math.min(1, bm.t / bm.ttl);
        var half = (W * 0.5 + 40) * Math.min(1, Math.pow(bk, 0.32));
        var hh = bm.h * (1 - bk * 0.68);
        var ba = (1 - bk) * 0.95;
        if (cx && ba > 0.01) {
          var x0 = bm.x0 - half;
          var x1 = bm.x0 + half;
          var gr = cx.createLinearGradient(x0, 0, x1, 0);
          gr.addColorStop(0, 'rgba(255,255,255,0)');
          gr.addColorStop(0.5, bm.color);
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          cx.save();
          cx.globalAlpha = ba;
          cx.fillStyle = gr;
          cx.fillRect(x0, bm.y - hh / 2, half * 2, hh);
          cx.globalAlpha = ba * 0.9;
          cx.fillStyle = gr;
          cx.fillRect(x0, bm.y - hh * 0.16, half * 2, hh * 0.32);
          cx.restore();
        }
        if (bk >= 1) beams.splice(i, 1);
      }

      // schegge e scintille
      for (i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        if (p.delay > 0) { p.delay -= dt; continue; }
        p.t += dt;
        if (p.t >= p.ttl) { parts.splice(i, 1); continue; }
        p.vy += p.g * s;
        p.vx *= 1 - p.drag * s;
        p.vy *= 1 - p.drag * s;
        p.x += p.vx * s;
        p.y += p.vy * s;
        p.rot += p.vr * s;
        if (!cx) continue;
        var life = 1 - p.t / p.ttl;
        cx.save();
        cx.globalAlpha = Math.max(0, Math.min(1, life * 1.3));
        if (p.kind === 'spark') {
          cx.strokeStyle = p.color;
          cx.lineWidth = p.w;
          cx.lineCap = 'round';
          cx.beginPath();
          cx.moveTo(p.x, p.y);
          cx.lineTo(p.x - p.vx * 0.028, p.y - p.vy * 0.028);
          cx.stroke();
        } else {
          cx.translate(p.x, p.y);
          cx.rotate(p.rot);
          cx.fillStyle = p.color;
          cx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          if (p.core) {
            cx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            cx.fillRect(-p.w / 5, -p.h / 5, p.w * 0.4, p.h * 0.4);
          }
        }
        cx.restore();
      }

      if (parts.length || rings.length || beams.length) {
        raf = requestAnimationFrame(step);
      }
    }

    // schegge e scintille da un punto, con eventuale ritardo in ms
    function emit(x, y, color, n, power, delay) {
      power = power || 1;
      for (var k2 = 0; k2 < n; k2++) {
        if (parts.length >= MAX_PARTS) break;
        var ang = Math.random() * Math.PI * 2;
        var sp = (90 + Math.random() * 300) * power;
        var spark = Math.random() < 0.55;
        parts.push({
          kind: spark ? 'spark' : 'shard',
          x: x,
          y: y,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp - 60 * power,
          g: 620,
          drag: 1.6,
          w: spark ? 2 + Math.random() * 2 : 3 + Math.random() * 6,
          h: 3 + Math.random() * 6,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 16,
          color: color,
          core: !spark && Math.random() < 0.4,
          ttl: 420 + Math.random() * 460,
          t: 0,
          delay: delay || 0
        });
      }
      run();
    }

    function ring(x, y, color, r1, ms, delay, width) {
      rings.push({
        x: x, y: y, r0: 8, r1: r1, w: width || 10, color: color,
        t: 0, ttl: ms || 520, delay: delay || 0, a: 0.85
      });
      run();
    }

    function beam(y, color, delay) {
      var bb = boardEl.getBoundingClientRect();
      beams.push({
        x0: bb.left + bb.width / 2, y: y,
        h: Math.max(12, bb.width / 7), color: color,
        t: 0, ttl: 500, delay: delay || 0
      });
      run();
    }

    function flash(n, color) {
      if (!flashEl) return;
      flashEl.style.setProperty('--fc', color || '#ffe9b0');
      flashEl.style.setProperty('--fa', String(Math.min(0.72, 0.2 + n * 0.16)));
      flashEl.classList.remove('on');
      void flashEl.offsetWidth;
      flashEl.classList.add('on');
    }

    var raysTimer = 0;
    function rays(color) {
      if (!raysEl) return;
      raysEl.style.setProperty('--rc', color || '#fffdf6');
      raysEl.classList.remove('on');
      void raysEl.offsetWidth;
      raysEl.classList.add('on');
      clearTimeout(raysTimer);
      raysTimer = setTimeout(function () { raysEl.classList.remove('on'); }, 980);
    }

    var bannerTimer = 0;
    function banner(main, sub, color) {
      if (!bannerEl) return;
      bannerEl.innerHTML =
        '<div class="big" style="--fc:' + color + '">' + main + '</div>' +
        (sub ? '<div class="sub">' + sub + '</div>' : '');
      bannerEl.classList.remove('show');
      void bannerEl.offsetWidth;
      bannerEl.classList.add('show');
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(function () {
        bannerEl.classList.remove('show');
        bannerEl.innerHTML = '';
      }, 1180);
    }

    // una riga che scoppia: raggio a tutto schermo, lampo di luce sulla riga
    // e detriti che volano oltre il bordo della tavola
    function rowBoom(row, color, delay, n) {
      var r = cells[idx(row, 0)].getBoundingClientRect();
      var y = r.top + r.height / 2;
      beam(y, color, delay);
      var bb = boardEl.getBoundingClientRect();
      ring(bb.left + bb.width / 2, y, color, Math.max(W, H) * 0.75, 640, delay, 12 + n * 3);
      for (var c = 0; c < COLS; c += 2) {
        var cr = cells[idx(row, c)].getBoundingClientRect();
        emit(cr.left + cr.width / 2, cr.top + cr.height / 2,
          color, 3 + n, 1.1 + n * 0.1, delay + c * 8);
      }
    }

    return {
      emit: emit, ring: ring, beam: beam, flash: flash, rays: rays,
      banner: banner, rowBoom: rowBoom, clear: clear, size: size
    };
  })();

  function punchBoard(color, hits) {
    // hits = quanti colpi insieme: la tavola pulsa di piu' quando e' una mega
    var k = Math.min(Math.max((hits | 0) - 1, 0), 4);
    boardEl.style.setProperty('--pc', color || '#fffdf6');
    boardEl.style.setProperty('--pk', String(1.045 + k * 0.022));
    boardEl.classList.remove('punch');
    void boardEl.offsetWidth;
    boardEl.classList.add('punch');
    clearTimeout(punchTimer);
    punchTimer = setTimeout(function () { boardEl.classList.remove('punch'); }, 520);
  }
  var punchTimer = 0;

  // ordine di scoppio delle righe: prima la piu' in basso, poi si sale.
  // Righe attaccate quasi insieme, righe separate a distanza (in sequenza).
  function burstPlan(rows) {
    var sorted = rows.slice().sort(function (a, b) { return b - a; });
    var plan = {};
    var at = 0;
    for (var k = 0; k < sorted.length; k++) {
      if (k > 0) at += (sorted[k - 1] - sorted[k] === 1) ? T.rowNear : T.rowFar;
      plan[sorted[k]] = at;
    }
    return plan;
  }

  // scoppio di un blocco: lampo bianco, onda d'urto colorata e quattro
  // schegge che schizzano via. delay in ms, dall'inizio del turno.
  function burst(i, color, delay, rows) {
    var d = delay || 0;
    var rr = cells[i].getBoundingClientRect();
    // detriti veri che escono dal blocco e volano via per lo schermo
    fx.emit(rr.left + rr.width / 2, rr.top + rr.height / 2, color,
      rows > 1 ? 6 : 4, rows > 1 ? 1.25 : 1, d);
    var b = document.createElement('i');
    b.className = 'burst' + (rows > 1 ? ' multi' : '');
    b.style.setProperty('--c', color);
    b.style.setProperty('--dl', d + 'ms');
    b.style.setProperty('--bd', T.burst + 'ms');
    for (var k = 0; k < 4; k++) {
      var sh = document.createElement('i');
      sh.className = 'sh';
      var ang = Math.PI * 0.25 + k * Math.PI * 0.5 + (Math.random() - 0.5) * 0.6;
      var len = (rows > 1 ? 48 : 34) * (0.75 + Math.random() * 0.55);
      sh.style.setProperty('--dx', Math.round(Math.cos(ang) * len) + 'px');
      sh.style.setProperty('--dy', Math.round(Math.sin(ang) * len) + 'px');
      sh.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 240) + 'deg');
      sh.style.animationDelay = (d + 6 + k * 9) + 'ms';
      sh.style.animationDuration = Math.round(T.burst * 0.8) + 'ms';
      b.appendChild(sh);
    }
    cells[i].appendChild(b);
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, d + T.burst + 200);
  }

  function popScore(text, big) {
    var r = boardEl.getBoundingClientRect();
    var el = document.createElement('div');
    el.className = 'pop';
    el.textContent = text;
    el.style.left = (r.left + r.width / 2) + 'px';
    el.style.top = (r.top + r.height * 0.35) + 'px';
    el.style.fontSize = (26 + Math.min(big, 4) * 6) + 'px';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1150);
  }

  // secondi guadagnati: sale sotto l'orologio, verde, senza coprire i punti
  function popTime(secs) {
    if (!timerEl || timerEl.hidden) return;
    var r = timerEl.getBoundingClientRect();
    var el = document.createElement('div');
    el.className = 'pop time-pop';
    el.textContent = '+' + (Math.round(secs * 10) / 10) + 's';
    el.style.left = (r.left + r.width / 2) + 'px';
    el.style.top = (r.bottom + 14) + 'px';
    el.style.fontSize = '24px';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1150);
  }

  var shakeTimer = 0;
  function shake(times) {
    // da 6 colpi in su lo schermo trema davvero (mega esplosione)
    var hard = times >= 6;
    clearTimeout(shakeTimer);
    appEl.classList.remove('shake', 'shake-hard');
    void appEl.offsetWidth;
    appEl.style.animationDuration = (hard ? 0.5 : 0.2 + Math.min(times, 4) * 0.04) + 's';
    appEl.classList.add(hard ? 'shake-hard' : 'shake');
    shakeTimer = setTimeout(function () { appEl.classList.remove('shake', 'shake-hard'); }, hard ? 560 : 400);
  }

  var toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1900);
  }

  /* ---------------- drag reale del pezzo ---------------- */
  var drag = null;

  function boardStep() {
    var r = cells[0].getBoundingClientRect();
    return r.width + GAP;
  }

  function barById(id) {
    for (var i = 0; i < S.bars.length; i++) {
      if (S.bars[i].id === id) return S.bars[i];
    }
    return null;
  }

  // blocchi che si muovono insieme al pezzo trascinato (solo SCIVOLAMENTO):
  // durante il trascinamento si spostano dal vivo, a fine mossa si azzerano.
  // Si muove solo il blocco (.cb) e non la casella: cosi' la griglia resta al
  // suo posto e non compaiono caselle trasparenti.
  var followCells = [];
  var followRows = [];
  function clearFollow() {
    for (var i = 0; i < followCells.length; i++) {
      var cbEl = cells[followCells[i].i].firstChild;
      cbEl.style.transition = '';
      cbEl.style.transform = '';
      cbEl.style.zIndex = '';
    }
    followCells = [];
    followRows = [];
  }
  // offset di ogni riga: parte dalla riga sotto e si ferma al suo spazio
  function followOffsets(dx, step) {
    var out = [];
    var px = dx;
    for (var i = 0; i < followRows.length; i++) {
      var lo = -followRows[i].left * step;
      var hi = followRows[i].right * step;
      px = px < lo ? lo : px > hi ? hi : px;
      out.push(px);
    }
    return out;
  }
  function followMove(dx, step, ms) {
    var off = followOffsets(dx, step);
    for (var i = 0; i < followCells.length; i++) {
      var f = followCells[i];
      var cbEl = cells[f.i].firstChild;
      var v = off[f.r];
      cbEl.style.transition = ms
        ? 'transform ' + ms + 'ms cubic-bezier(.2,.9,.3,1)'
        : 'transform 0.08s linear';
      cbEl.style.transform = v ? 'translate3d(' + v + 'px,0,0)' : '';
      cbEl.style.zIndex = v ? '3' : '';
    }
  }
  // i blocchi che seguono si muovono a pixel, con la stessa morbidezza del
  // pezzo in mano: niente scatti da una casella all'altra
  function shiftFollow(dx, step) {
    followMove(dx, step, 0);
  }
  // a fine trascinamento ogni riga scatta nella sua casella come il pezzo scelto
  function snapFollow(dx, ms, step) {
    followMove(dx, step, ms);
  }

  function clearDragMarks() {
    if (!drag) return;
    for (var i = 0; i < drag.marks.length; i++) {
      cells[drag.marks[i]].classList.remove('target-hint', 'wclear');
    }
    drag.marks = [];
  }

  function paintDragMarks() {
    if (!drag) return;
    var bar = drag.bar;
    var row = bar.row;
    var col = drag.target;
    clearDragMarks();
    for (var k = 0; k < bar.len; k++) {
      var ci = idx(row, col + k);
      cells[ci].classList.add('target-hint');
      drag.marks.push(ci);
    }
    var count = 0;
    for (var c = 0; c < COLS; c++) {
      var filledCell = S.cellColor[idx(row, c)] ? 1 : 0;
      if (c >= col && c < col + bar.len) filledCell = 1;
      count += filledCell;
    }
    if (count === COLS) {
      for (var c2 = 0; c2 < COLS; c2++) {
        var cj = idx(row, c2);
        cells[cj].classList.add('wclear');
        if (drag.marks.indexOf(cj) === -1) drag.marks.push(cj);
      }
    }
  }

  function startDrag(bar, e) {
    var cs = cells[0].getBoundingClientRect().width;
    var step = cs + GAP;
    var base = cells[idx(bar.row, bar.col)].getBoundingClientRect();

    var el = document.createElement('div');
    el.className = 'drag-piece';
    el.style.width = (bar.len * cs + (bar.len - 1) * GAP) + 'px';
    el.style.height = cs + 'px';
    for (var k = 0; k < bar.len; k++) {
      var blk = document.createElement('i');
      blk.className = 'dp';
      blk.style.left = (k * step) + 'px';
      blk.style.width = (cs + (k < bar.len - 1 ? GAP : 0)) + 'px';
      blk.style.height = cs + 'px';
      if (k > 0) { blk.style.borderTopLeftRadius = blk.style.borderBottomLeftRadius = '0'; }
      else blk.style.borderLeftWidth = '2px';
      if (k < bar.len - 1) { blk.style.borderTopRightRadius = blk.style.borderBottomRightRadius = '0'; }
      else blk.style.borderRightWidth = '2px';
      blk.style.setProperty('--c', COLORS[bar.color - 1]);
      if (S.spark[idx(bar.row, bar.col + k)]) blk.classList.add('spark');
      if (freeJolly(idx(bar.row, bar.col + k))) blk.classList.add('jolly');
      if (freeRoam(idx(bar.row, bar.col + k))) blk.classList.add('roam');
      el.appendChild(blk);
    }
    el.style.left = base.left + 'px';
    el.style.top = (base.top - 4) + 'px';   // il pezzo in mano sta un po' sollevato
    document.body.appendChild(el);

    for (var j = 0; j < bar.len; j++) {
      cells[idx(bar.row, bar.col + j)].classList.add('lifted');
    }

    // in SCIVOLAMENTO parte la catena dei pezzi appoggiati sopra: durante il
    // trascinamento si spostano dal vivo, ognuno fino al suo ostacolo.
    // Arcobaleno e bussola vanno da soli: non trascinano nessun pezzo.
    var isJolly = freeJolly(idx(bar.row, bar.col)) && bar.len === 1;
    var isRoam = freeRoam(idx(bar.row, bar.col)) && bar.len === 1;
    var chain = (isJolly || isRoam) ? [] : slideRows(bar);
    var own = rowRoom({ row: bar.row, bars: [bar] });
    followCells = [];
    followRows = [];
    for (var mq = 0; mq < chain.length; mq++) {
      var room = rowRoom(chain[mq]);
      followRows.push({ left: room.left, right: room.right });
      for (var mb = 0; mb < chain[mq].bars.length; mb++) {
        var bf = chain[mq].bars[mb];
        for (var mk = 0; mk < bf.len; mk++) {
          followCells.push({ i: idx(bf.row, bf.col + mk), r: mq });
        }
      }
    }

    // il JOLLY libero passa sopra gli altri blocchi in ogni modalita': arriva
    // ovunque nella riga e atterra nel primo buco libero che trova. Da
    // ghiacciato no: vale come un blocco normale.
    var wide = isJolly || isRoam;
    var left = wide ? 0 : Math.max(0, bar.col - own.left);
    var right = wide ? COLS - bar.len : Math.min(COLS - bar.len, bar.col + own.right);
    var g0 = cells[0].getBoundingClientRect();
    // il passo in verticale puo' differire di poco da quello in orizzontale
    var stepY = ROWS > 1 ? (cells[idx(1, 0)].getBoundingClientRect().top - g0.top) : step;

    drag = {
      bar: bar,
      el: el,
      startX: e.clientX,
      startY: e.clientY,
      baseX: base.left,
      baseY: base.top - 4,
      baseCol: bar.col,
      left: left,
      right: right,
      step: step,
      stepY: stepY,
      target: bar.col,
      moved: false,
      marks: [],
      // bussola: la copia cammina di cella in cella lungo il percorso libero
      roam: isRoam,
      land: null,
      landCell: null,
      roamGoal: -1,
      roamShown: idx(bar.row, bar.col),
      roamTimer: 0,
      markKey: ''
    };

    window.addEventListener('pointermove', onDragMove, { passive: false });
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragUp);
    if (isRoam) {
      el.style.transition = 'transform ' + ROAM_STEP_MS + 'ms linear';
      drag.markKey = 'home';
    } else paintDragMarks();
  }

  // trascinamento della bussola: segue il percorso libero. La copia cammina
  // di cella in cella nel vuoto, nelle quattro direzioni (su, giu', destra,
  // sinistra), anche girando intorno agli altri blocchi, e va verso la cella
  // indicata dal dito. Se li' sotto c'e' posto scende subito nel vuoto fino
  // all'appoggio: quello che vedi e' dove finira'. Se invece ricadrebbe al suo
  // posto (nessun appoggio sotto) la copia si spegne e la mossa non vale.
  // Non passa mai sopra i blocchi.
  var ROAM_STEP_MS = 55;

  function hintText(msg) {
    if (!hintEl) return;
    hintEl.textContent = (msg === undefined || msg === null) ? (hintEl.dataset.base || '') : msg;
  }

  // coordinate della copia per una cella della griglia
  function roamPlace(cell) {
    var r = Math.floor(cell / COLS);
    var c = cell % COLS;
    drag.el.style.transform =
      'translate3d(' + ((c - drag.baseCol) * drag.step) + 'px,' +
      ((r - drag.bar.row) * drag.stepY) + 'px,0)';
  }

  // prima cella del percorso libero da "from" a "to" (BFS sul vuoto; la cella
  // di partenza della bussola conta libera perche' il blocco l'ha lasciata)
  function roamNextStep(from, to, start) {
    if (from === to) return to;
    var prev = {};
    prev[from] = -1;
    var queue = [from];
    var dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    var hit = false;
    for (var head = 0; head < queue.length && !hit; head++) {
      var cur = queue[head];
      var cr = Math.floor(cur / COLS), cc = cur % COLS;
      for (var d = 0; d < 4; d++) {
        var nr = cr + dirs[d][0], nc = cc + dirs[d][1];
        if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
        var ni = idx(nr, nc);
        if (prev[ni] !== undefined) continue;
        if (S.cellColor[ni] && ni !== to && ni !== start) continue;
        prev[ni] = cur;
        if (ni === to) { hit = true; break; }
        queue.push(ni);
      }
    }
    if (prev[to] === undefined) return from;
    var step = to;
    while (prev[step] !== from) step = prev[step];
    return step;
  }

  // un passo della copia verso la cella da mostrare: la cella scelta dal dito
  // oppure, se li' c'e' appoggio, la casella piu' in basso dove atterra
  function roamTick() {
    if (drag) drag.roamTimer = 0;
    if (!drag || !drag.roam) return;
    var bar = drag.bar;
    var start = idx(bar.row, bar.col);
    var goal = drag.roamGoal;
    var land = drag.land;
    var dest = land ? idx(land.row, land.col) : (goal >= 0 ? goal : start);
    var shown = drag.roamShown;
    drag.el.classList.toggle('bad', goal >= 0 && !land && shown === goal);
    if (shown === dest) return;
    var next = roamNextStep(shown, dest, start);
    if (next === shown) return;
    drag.roamShown = next;
    roamPlace(next);
    drag.el.classList.toggle('bad', goal >= 0 && !land && next === goal);
    drag.roamTimer = setTimeout(roamTick, ROAM_STEP_MS);
  }

  function roamDrag(dx, dy) {
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) drag.moved = true;
    var bar = drag.bar;
    var start = idx(bar.row, bar.col);
    var goal = -1;
    var land = null;
    // cella della griglia sotto il dito, dentro i bordi
    var tr = bar.row + Math.round(dy / drag.stepY);
    var tc = bar.col + Math.round(dx / drag.step);
    if (tr < 0) tr = 0; else if (tr >= ROWS) tr = ROWS - 1;
    if (tc < 0) tc = 0; else if (tc >= COLS) tc = COLS - 1;
    if (drag.moved && idx(tr, tc) !== start) {
      goal = idx(tr, tc);
      var search = roamSearch(bar);
      // cella del dito non raggiungibile: si ferma sulla cella libera
      // raggiungibile piu' vicina (a parita' di distanza, la piu' vicina
      // lungo il percorso)
      if (search.dist[goal] === undefined) {
        var best = -1;
        var bestD = 1e9;
        var bestS = 1e9;
        for (var key in search.dist) {
          var ci = Number(key);
          if (ci === search.start) continue;
          var cr = Math.floor(ci / COLS);
          var cc = ci % COLS;
          var md = Math.abs(cr - tr) + Math.abs(cc - tc);
          if (md < bestD || (md === bestD && search.dist[ci] < bestS)) {
            best = ci;
            bestD = md;
            bestS = search.dist[ci];
          }
        }
        goal = best;
      }
      if (goal >= 0) land = roamDrop(bar, Math.floor(goal / COLS), goal % COLS);
    }

    drag.roamGoal = goal;
    drag.land = land;
    drag.landCell = goal >= 0 ? { row: Math.floor(goal / COLS), col: goal % COLS } : null;

    // segno della destinazione vera (dove atterra) e avviso se li' non puo'
    // restare: senza appoggio la bussola ricadrebbe al suo posto
    var bad = goal >= 0 && !land;
    var key = land ? land.row + ':' + land.col : (bad ? 'no:' + goal : 'home');
    if (key !== drag.markKey) {
      drag.markKey = key;
      clearDragMarks();
      if (land) {
        var mi = idx(land.row, land.col);
        cells[mi].classList.add('target-hint');
        drag.marks.push(mi);
      }
    }
    if (!bad) drag.el.classList.remove('bad');
    else if (drag.roamShown === goal) drag.el.classList.add('bad');
    hintText(bad ? 'Bussola: qui non ha appoggio, ricadrebbe al suo posto' : null);
    if (!drag.roamTimer) roamTick();
  }

  function onDragMove(e) {
    if (!drag) return;
    if (e.cancelable) e.preventDefault();
    var dx = e.clientX - drag.startX;
    var dy = e.clientY - drag.startY;
    if (drag.roam) { roamDrag(dx, dy); return; }
    if (Math.abs(dx) > 6) drag.moved = true;

    var minX = drag.baseX + (drag.left - drag.baseCol) * drag.step;
    var maxX = drag.baseX + (drag.right - drag.baseCol) * drag.step;
    var x = drag.baseX + dx;
    if (x < minX) x = minX;
    if (x > maxX) x = maxX;

    drag.el.style.transform = 'translate3d(' + (x - drag.baseX) + 'px,0,0)';

    var col = drag.baseCol + Math.round((x - drag.baseX) / drag.step);
    if (col < drag.left) col = drag.left;
    if (col > drag.right) col = drag.right;
    if (followCells.length) shiftFollow(x - drag.baseX, drag.step);
    if (col !== drag.target) {
      drag.target = col;
      paintDragMarks();
    }
  }

  function finishDragVisual() {
    if (drag && drag.roamTimer) { clearTimeout(drag.roamTimer); drag.roamTimer = 0; }
    if (drag && drag.roam) hintText(null);
    if (drag && drag.el && drag.el.parentNode) drag.el.parentNode.removeChild(drag.el);
    for (var i = 0; i < cells.length; i++) cells[i].classList.remove('lifted');
    clearFollow();
    if (drag) clearDragMarks();
    drag = null;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragUp);
  }

  function onDragUp() {
    if (!drag) return;
    var bar = drag.bar;
    var target = drag.target;
    var el = drag.el;
    var moved = drag.moved;

    clearDragMarks();

    // bussola: ferma il cammino della copia e rimette il testo di prima
    if (drag.roam) {
      if (drag.roamTimer) { clearTimeout(drag.roamTimer); drag.roamTimer = 0; }
      hintText(null);
    }

    // tocco secco su un blocco scintilla: nessuna mossa, nessun turno, solo
    // il contatore per il doppio tocco. Cosi' la tavola resta subito pronta
    // per il secondo tocco (niente attesa della scatto/commit).
    var tapAt = idx(bar.row, bar.col);
    if (!moved && bar.len === 1 && S.spark[tapAt] && target === bar.col) {
      instant(function () {
        cells[tapAt].classList.remove('lifted');
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      window.removeEventListener('pointermove', onDragMove);
      window.removeEventListener('pointerup', onDragUp);
      window.removeEventListener('pointercancel', onDragUp);
      drag = null;
      tapSpark(tapAt);
      return;
    }

    // il pezzo resta sollevato (invisibile nella riga) durante lo scatto:
    // quello che si muove e' solo la copia sotto la mano
    var isRoam = drag.roam;
    var landRow = bar.row;
    var snapCol = target;
    var snapRow = bar.row;
    if (isRoam) {
      // la bussola va dove ha trovato posto (cella scelta lungo il percorso
      // libero, poi giu' nel vuoto fino all'appoggio), altrimenti torna
      // dov'era.
      if (drag.land && drag.landCell) {
        target = drag.land.col;
        landRow = drag.land.row;
        snapCol = drag.land.col;
        snapRow = drag.land.row;
      } else {
        target = bar.col;
      }
      el.classList.remove('bad');
    } else if (freeJolly(idx(bar.row, bar.col)) && bar.len === 1) {
      // l'arcobaleno lasciato su un blocco va nel buco libero piu' vicino
      target = jollyLand(bar, target);
      snapCol = target;
    }
    var snapX = (snapCol - drag.baseCol) * drag.step;
    var snapY = isRoam ? (snapRow - bar.row) * drag.stepY : 0;
    el.style.transition = 'transform ' + T.slide + 'ms cubic-bezier(.2,.9,.3,1)';
    el.style.transform = 'translate3d(' + snapX + 'px,' + snapY + 'px,0)';
    snapFollow(snapX, T.slide, drag.step);

    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragUp);

    drag = null;
    S.busy = true;

    setTimeout(function () {
      // consegna istantanea: la copia sparisce e il blocco vero e' gia' al
      // suo posto, senza dissolvenza ne' scatto di posizione
      instant(function () {
        for (var j = 0; j < bar.len; j++) {
          cells[idx(bar.row, bar.col + j)].classList.remove('lifted');
        }
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      commitMove(bar, target, landRow);
    }, T.slide + 30);
  }

  function onBoardDown(e) {
    if (S.over || S.busy || drag) return;
    var cellEl = e.target.closest ? e.target.closest('.cell') : null;
    if (!cellEl) return;
    var i = Number(cellEl.dataset.i);
    var r = Math.floor(i / COLS);
    var c = i % COLS;

    if (S.armed) {
      e.preventDefault();
      usePower(S.armed, r, c);
      return;
    }

    var bar = barById(S.cellBar[i]);
    if (!bar) return;
    e.preventDefault();
    startDrag(bar, e);
  }

  /* ---------------- overlay ---------------- */
  function showSheet(html, cls) {
    sheet.className = 'sheet' + (cls ? ' ' + cls : '');
    sheet.innerHTML = html;
    overlay.classList.remove('hidden');
  }
  function hideSheet() {
    overlay.classList.add('hidden');
    // si torna in gioco: in ATTACCO l'orologio riparte da qui
    if (S.hasGame && !S.over) startClock();
    renderHold();
  }

  function tilesRow() {
    var out = '<div class="logo-tiles" aria-hidden="true">';
    for (var i = 0; i < COLORS.length; i++) out += '<i style="--c:' + COLORS[i] + '"></i>';
    return out + '</div>';
  }

  function stat(k, v, cls) {
    return '<div class="stat"><span class="stat-k">' + k + '</span>' +
      '<span class="stat-v' + (cls ? ' ' + cls : '') + '">' + v + '</span></div>';
  }

  // data e ora corte per lo storico: 07/12 19:42
  function fmtDate(ts) {
    var d = new Date(ts);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // elenco compatto delle partite gia' concluse (serve nella fine partita)
  function histBlock(title, n, skip) {
    skip = skip | 0;
    if (S.hist.length <= skip) return '';
    var out = '<div class="hist"><div class="hist-k">' + title + '</div>';
    var end = Math.min(S.hist.length, skip + n);
    for (var i = skip; i < end; i++) {
      var e = S.hist[i];
      out += '<div class="daily-row">' +
        '<span class="daily-txt"><b>' + MODES[e.m].label + '</b>' +
          '<small>' + fmtDate(e.t) + '</small></span>' +
        '<span class="daily-st">' + (e.s | 0) + '</span>' +
      '</div>';
    }
    return out + '</div>';
  }

  // menu principale: logo, record e livello, scelta della modalita', un solo
  // tasto grande per giocare e, sotto, gli strumenti in quattro caselle
  // uguali. La sfida del giorno resta a parte, con obiettivo e premio.
  function showMenu() {
    clearHandPick();
    var live = S.hasGame && !S.over;
    var head =
      '<div class="menu-hero">' + tilesRow() +
        '<h2 class="logo">PIXEL<span>ROWS</span></h2>' +
        '<div class="tag">RIGHE CHE SALGONO</div>' +
      '</div>' +
      '<div class="stats two">' +
        stat('RECORD', S[recKey()]) +
        stat('LIVELLO', live ? S.level : 1) +
      '</div>';

    // le tre modalita' sempre in vista: quella attiva e' accesa. Toccarne
    // un'altra cambia modalita' (se c'e' una partita in corso si chiede prima)
    var tabs = '';
    var TAB_LIST = [['classic', 'CLASSICA'], ['attack', 'ATTACCO'], ['slide', 'SCIVOLAMENTO']];
    for (var ti = 0; ti < TAB_LIST.length; ti++) {
      var tk = TAB_LIST[ti][0];
      tabs += '<button class="mode-tab' + (S.mode === tk ? ' on' : '') +
        '" data-act="pick' + tk + '" type="button">' + TAB_LIST[ti][1] + '</button>';
    }

    var cta = live
      ? '<button class="btn primary big" data-act="resume">' +
          '<svg class="pi btn-ico" aria-hidden="true"><use href="#i-play"/></svg>' +
          '<span class="btn-txt">CONTINUA<small>' + MODES[S.mode].label + ' &middot; ' + S.score + ' punti</small></span>' +
        '</button>' +
        '<button class="btn ghost slim" data-act="new">NUOVA PARTITA</button>'
      : '<button class="btn primary big" data-act="new">' +
          '<svg class="pi btn-ico" aria-hidden="true"><use href="#i-play"/></svg>' +
          '<span class="btn-txt">GIOCA<small>nuova partita</small></span>' +
        '</button>';

    // sfida del giorno: riga a se', con obiettivo, premio e stato di oggi
    var d = dailyCfg();
    var dState = !S.daily.played ? 'GIOCA' : (S.daily.won ? 'VINTA' : 'FALLITA');
    var dailyRow =
      '<button class="daily-row' + (S.daily.played ? ' done' : '') + '" data-act="daily" type="button">' +
        '<svg class="pi daily-ico" aria-hidden="true"><use href="#i-cal"/></svg>' +
        '<span class="daily-txt"><b>SFIDA DEL GIORNO</b>' +
          '<small>' + d.target + ' punti &middot; +1 ' + PW_LABEL[d.reward] + '</small></span>' +
        '<span class="daily-st">' + dState + '</span>' +
      '</button>';

    // strumenti: quattro caselle uguali, ognuna con il suo dato
    missionsToday();
    var mDone = 0;
    for (var mi = 0; mi < 3; mi++) if (S.missions.done[mi]) mDone++;
    var sDays = S.streak.days | 0;
    var tools =
      '<div class="menu-tools">' +
        '<button class="tool" data-act="missions" type="button">' +
          '<svg class="pi tool-ico" aria-hidden="true"><use href="#i-trophy"/></svg>' +
          '<span class="tool-txt"><b>MISSIONI</b><small>' + mDone + ' di 3 fatte</small></span>' +
        '</button>' +
        '<button class="tool" data-act="streak" type="button">' +
          '<svg class="pi tool-ico" aria-hidden="true"><use href="#i-cal"/></svg>' +
          '<span class="tool-txt"><b>SERIE</b><small>' + sDays + (sDays === 1 ? ' giorno' : ' giorni') + ' di fila</small></span>' +
        '</button>' +
        '<button class="tool" data-act="stats" type="button">' +
          '<svg class="pi tool-ico" aria-hidden="true"><use href="#i-medal"/></svg>' +
          '<span class="tool-txt"><b>STATISTICHE</b><small>' + (S.tot.games | 0) + ' partite</small></span>' +
        '</button>' +
        '<button class="tool" data-act="settings" type="button">' +
          '<svg class="pi tool-ico" aria-hidden="true"><use href="#i-gear"/></svg>' +
          '<span class="tool-txt"><b>IMPOSTAZIONI</b><small>suoni, musica</small></span>' +
        '</button>' +
      '</div>';

    showSheet(head +
      '<div class="menu-actions">' +
        '<div class="mode-tabs">' + tabs + '</div>' +
        cta +
        dailyRow +
        tools +
        '<button class="btn ghost slim" data-act="help">COME SI GIOCA<small>regole e blocchi</small></button>' +
      '</div>' +
      '<div class="foot">v' + APP_VER + ' &middot; blocchi scintilla</div>', 'menu');
  }

  // cambio modalita': vale per le partite nuove, quindi la partita in corso
  // si chiude (si chiede prima, se c'e')
  var pendingMode = 'classic';
  var MODE_LIST = [
    { k: 'classic', d: 'si va avanti finche la pila non tocca il soffitto' },
    { k: 'attack', d: 'due minuti di orologio, conta il punteggio' },
    { k: 'slide', d: 'i pezzi sopra scivolano con quello che muovi' }
  ];

  function showModePick() {
    var out = '<h2>MODALIT&Agrave;</h2>';
    for (var i = 0; i < MODE_LIST.length; i++) {
      var m = MODE_LIST[i];
      var on = S.mode === m.k;
      out += '<button class="set-row" data-act="pick' + m.k + '">' +
        '<span class="set-txt"><b>' + MODES[m.k].label + '</b><small>' + m.d + '</small></span>' +
        '<span class="set-st' + (on ? ' on' : '') + '">' + (on ? 'ATTIVA' : 'SCEGLI') + '</span>' +
      '</button>';
    }
    out += '<button class="btn" data-act="menu">ANNULLA</button>';
    showSheet(out, 'gameover');
  }

  function setMode(m) {
    S.mode = m;
    S.time = MODES[m].time;
    S.hasGame = false;
    clearGame();
    stopClock();
    saveStore();
    updateBest();
    renderTimer();
    renderHold();
    showMenu();
    showToast(MODES[m].label + ' \u00b7 nuova partita');
  }

  function askMode(m) {
    if (m === S.mode) { showMenu(); return; }
    if (S.hasGame && !S.over) { pendingMode = m; showModeConfirm(); return; }
    setMode(m);
  }

  function showModeConfirm() {
    showSheet(
      '<h2>CAMBIA MODALITA</h2>' +
      '<p class="ask">Passi a <b>' + MODES[pendingMode].label + '</b> e la partita in corso viene <b>cancellata</b>.<br>' +
      S.score + ' punti &middot; livello ' + S.level + ' &middot; ' + S.turn + ' turni</p>' +
      '<button class="btn danger" data-act="modeYes">SI, CAMBIA</button>' +
      '<button class="btn" data-act="menu">ANNULLA</button>',
      'gameover'
    );
  }

  // nuova partita a partita in corso: si chiede conferma, i progressi si perdono
  function showNewConfirm() {
    showSheet(
      '<h2>NUOVA PARTITA</h2>' +
      '<p class="ask">La partita in corso viene <b>cancellata</b>.<br>' +
      S.score + ' punti &middot; livello ' + S.level + ' &middot; ' + S.turn + ' turni</p>' +
      '<button class="btn danger" data-act="newYes">SI, RICOMINCIA</button>' +
      '<button class="btn" data-act="menu">ANNULLA</button>',
      'gameover'
    );
  }

  // statistiche di sempre + ultime dieci partite
  function showStats() {
    var t = S.tot;
    var avg = t.games ? Math.round(t.score / t.games) : 0;
    var rows = '';
    for (var i = 0; i < S.hist.length; i++) {
      var e = S.hist[i];
      rows += '<div class="daily-row">' +
        '<span class="daily-txt"><b>' + MODES[e.m].label + '</b>' +
          '<small>' + fmtDate(e.t) + ' &middot; ' + (e.r | 0) + ' righe &middot; x' + (e.c | 0) + '</small></span>' +
        '<span class="daily-st">' + (e.s | 0) + '</span>' +
      '</div>';
    }
    showSheet(
      '<h2>STATISTICHE</h2>' +
      '<div class="stats six">' +
        stat('PARTITE', t.games) +
        stat('RIGHE', t.rows) +
        stat('SCINTILLE', t.sparks) +
        stat('COMBO MAX', 'x' + t.combo) +
        stat('MEDIA', avg) +
        stat('RECORD', S.best) +
      '</div>' +
      (rows
        ? '<div class="hist"><div class="hist-k">ULTIME 10 PARTITE</div>' + rows + '</div>'
        : '<p class="ask">Nessuna partita registrata: gioca la prima.</p>') +
      '<button class="btn ghost" data-act="medals">MEDAGLIE ' + S.medals.length + '/' + MEDAL_DEFS.length +
        '<small>traguardi permanenti</small></button>' +
      '<button class="btn ghost" data-act="resetAsk">AZZERA I RECORD<small>tutte le modalit&agrave;</small></button>' +
      '<button class="btn primary" data-act="menu">TORNA AL MENU</button>',
      'gameover'
    );
  }

  // azzerare i record: prima si chiede, perche' non si torna indietro
  function showResetConfirm() {
    showSheet(
      '<h2>AZZERARE I RECORD?</h2>' +
      '<p class="ask">Spariscono i primati delle quattro modalit&agrave;:<br>' +
        '<b>CLASSICA</b> ' + S.best + ' &middot; <b>ATTACCO</b> ' + S.bestAttack +
        ' &middot; <b>SCIVOLAMENTO</b> ' + S.bestSlide + ' &middot; <b>SFIDA</b> ' + S.bestDaily + '</p>' +
      '<p class="ask">Partite, statistiche e portachiavi <b>restano</b>.<br>' +
        'I record azzerati <b>non si recuperano</b>.</p>' +
      '<button class="btn danger" data-act="resetYes">SI, AZZERA I RECORD</button>' +
      '<button class="btn" data-act="stats">ANNULLA</button>',
      'gameover'
    );
  }

  // solo i tre record (e il badge "record battuto" della partita in corso):
  // partite giocate, statistiche e portachiavi restano come sono
  function resetRecords() {
    S.best = 0;
    S.bestAttack = 0;
    S.bestDaily = 0;
    S.bestSlide = 0;
    S.beatRecord = false;
    S.prevRecord = 0;
    saveStore();
    // la partita salvata si porta dietro i record: va riscritta, altrimenti
    // riaprendo l'app loadGame() rimetterebbe il vecchio primato
    if (S.hasGame && !S.over) saveGame();
    updateBest();
    updateScore();
    showToast('RECORD AZZERATI');
    showStats();
  }

  // missioni del giorno: tre traguardi, con premio e avanzamento
  function showMissions() {
    missionsToday();
    var cfg = missionsCfg();
    var out = '<h2>MISSIONI DEL GIORNO</h2>' +
      '<p class="ask">Tre traguardi al giorno, uguali fino a mezzanotte.<br>' +
        'Ognuno porta <b>+1 bonus</b> nel portachiavi.</p><div class="hist">';
    for (var i = 0; i < 3; i++) {
      var c = cfg[i];
      var done = S.missions.done[i];
      var got = S.missions.got[i];
      out += '<div class="daily-row' + (done ? ' done' : '') + '">' +
        '<span class="daily-txt"><b>' + c.label + '</b>' +
          '<small>+1 ' + PW_LABEL[c.reward] + ' &middot; ' +
            (done ? 'FATTA' : got + '/' + c.goal) + '</small></span>' +
        '<span class="daily-st">' + (done ? 'OK' : Math.round(100 * got / c.goal) + '%') + '</span>' +
      '</div>';
    }
    showSheet(out +
      '</div>' +
      '<button class="btn primary" data-act="menu">TORNA AL MENU</button>',
      'gameover'
    );
  }

  // medaglie: tutte, con la barra di avanzamento per quelle che mancano
  function showMedals() {
    var out = '<h2>MEDAGLIE</h2>' +
      '<p class="ask">Traguardi permanenti: restano anche azzerando i record.</p><div class="medals">';
    for (var i = 0; i < MEDAL_DEFS.length; i++) {
      var m = MEDAL_DEFS[i];
      var got = S.medals.indexOf(m.id) !== -1;
      var v = Math.min(medalValue(m), m.g);
      out += '<div class="medal' + (got ? ' got' : '') + '">' +
        '<span class="medal-ico">' + (got ? '&#9733;' : '&middot;') + '</span>' +
        '<span class="medal-txt"><b>' + m.t + '</b><small>' + m.d + '</small></span>' +
        '<span class="medal-n">' + (got ? 'OK' : v + '/' + m.g) + '</span>' +
      '</div>';
    }
    showSheet(out + '</div>' +
      '<button class="btn primary" data-act="stats">TORNA ALLE STATISTICHE</button>',
      'gameover');
  }

  // serie di giorni: spiegazione e premio di oggi
  function showStreak() {
    var n = S.streak.days | 0;
    var today = S.streak.last === dateKey();
    showSheet(
      '<h2>SERIE DI GIORNI</h2>' +
      '<p class="ask">Gioca almeno una partita al giorno: la serie cresce.<br>' +
        'Da <b>3 giorni</b> in fila vinci <b>2 bonus</b>, da <b>7</b> ne vinci <b>3</b>.</p>' +
      '<div class="stats">' +
        stat('SERIE', n) +
        stat('OGGI', today ? 'FATTO' : '+1 BONUS') +
      '</div>' +
      '<button class="btn primary" data-act="menu">TORNA AL MENU</button>',
      'gameover');
  }

  /* ---------------- impostazioni ---------------- */
  function pct(v) { return Math.round(Math.max(0, Math.min(1, v)) * 100); }

  // pannello unico: suoni, musica e vibrazione, con i due volumi separati
  function showSettings() {
    var vs = pct(S.vol), vm = pct(S.mvol);
    showSheet(
      '<h2>IMPOSTAZIONI</h2>' +
      '<button class="set-row" data-act="sound">' +
        '<span class="set-txt"><b>SUONI</b><small>scoppi, livelli, bonus</small></span>' +
        '<span class="set-st' + (S.sound ? ' on' : '') + '">' + (S.sound ? 'ON' : 'OFF') + '</span>' +
      '</button>' +
      '<label class="vol-row"><span class="vol-k">VOLUME SUONI</span>' +
        '<input class="vol" type="range" min="0" max="100" step="5" data-vol="sfx" value="' + vs + '">' +
        '<span class="vol-n">' + vs + '%</span></label>' +
      '<button class="set-row" data-act="music">' +
        '<span class="set-txt"><b>MUSICA</b><small>sottofondo generato</small></span>' +
        '<span class="set-st' + (S.music ? ' on' : '') + '">' + (S.music ? 'ON' : 'OFF') + '</span>' +
      '</button>' +
      '<label class="vol-row"><span class="vol-k">VOLUME MUSICA</span>' +
        '<input class="vol" type="range" min="0" max="100" step="5" data-vol="music" value="' + vm + '">' +
        '<span class="vol-n">' + vm + '%</span></label>' +
      '<button class="set-row" data-act="vibe">' +
        '<span class="set-txt"><b>VIBRA</b><small>solo quando salta una riga</small></span>' +
        '<span class="set-st' + (S.vibe ? ' on' : '') + '">' + (S.vibe ? 'ON' : 'OFF') + '</span>' +
      '</button>' +
      '<button class="btn primary" data-act="menu">TORNA AL MENU</button>',
      'gameover');
  }

  // pausa: un foglio che copre la tavola. L'orologio e' fermo perche' con
  // l'overlay aperto clockPaused() e' vero.
  function showPause() {
    if (!S.hasGame || S.over || S.busy) return;
    showSheet(
      '<h2>IN PAUSA</h2>' +
      '<p class="ask">La partita &egrave; ferma: l&rsquo;orologio non corre.<br>' +
        MODES[S.mode].label + ' &middot; ' + S.score + ' punti &middot; livello ' + S.level + '</p>' +
      '<button class="btn primary" data-act="resume">CONTINUA</button>' +
      '<button class="btn" data-act="menu">MENU</button>',
      'gameover');
  }

  function showHelp() {
    showSheet(
      '<h2>COME SI GIOCA</h2>' +
      '<ul class="help">' +
      '<li>Ogni pezzo ha <b>da 1 a 4 blocchi</b> dello stesso colore. La linea scura segna dove finisce un pezzo e comincia il successivo.</li>' +
      '<li><b>Trascina un pezzo solo in orizzontale</b>, nella sua riga: si muove davvero, non passa attraverso gli altri.</li>' +
      '<li>I pezzi <b>cadono interi</b>: un pezzo da 2 non si spezza in due blocchi e scende solo se tutte le sue colonne sono libere. Vale anche per quelli sopra: se restano sul vuoto cadono subito, anche quando sale una riga nuova. Nessun blocco resta sospeso.</li>' +
      '<li>Per questo le righe arrivano con <b>più buchi, larghi e casuali</b>: cerca il buco largo come il pezzo e fallo cadere dentro per chiudere la riga sotto.</li>' +
      '<li>Ogni tua mossa entra <b>una riga intera dal basso</b> e <b>spinge la pila in alto di una riga</b>.</li>' +
      '<li><b>Blocchi di ghiaccio</b> (solo <b>CLASSICA</b>): sopra il colore del pezzo c&rsquo;è un guscio di ghiaccio e servono <b>due colpi</b>. Al primo il ghiaccio si spezza e resta il blocco, al secondo scoppia. In <b>ATTACCO 2:00</b> non ci sono: ogni blocco cade con un colpo solo.</li>' +
      '<li>Riempi una <b>riga intera</b> e scoppia: <b>+100</b>, e tutto quello che sta sopra scende.</li>' +
      '<li><b>TAVOLA PULITA</b>: se svuoti tutte le caselle arrivano <b>+500 punti</b> (e 5 secondi in ATTACCO), poi due righe nuove.</li>' +
      '<li>Ogni <b>1000 punti</b> arriva un <b>BLOCCO SCINTILLA</b>: uno solo, dorato e luccicante. Quando la sua riga si chiude <b>esplode</b> e spazza via i blocchi intorno (3x3). Puoi anche farlo scoppiare quando vuoi con un <b>doppio tocco</b> sul blocco: esplode dove si trova, al posto della mossa.</li>' +
      '<li>Il <b>LIVELLO</b> sale con il <b>punteggio</b> (prima soglia 1200, poi sempre pi\u00f9 in l\u00e0) e non si ferma: fino al <b>sesto livello</b> le righe arrivano pi\u00f9 strette e pi\u00f9 dure, oltre la difficolt\u00e0 resta ferma ma il livello continua a salire.</li>' +
      '<li>Ogni <b>cambio di livello</b> ti regala un <b>bonus</b>, scelto tra quattro: <b>MARTELLO</b> (toglie un pezzo), <b>RAZZO</b> (toglie tutta la riga), <b>MANO</b> (sposta un blocco in un buco) e <b>PAUSA RIGHE</b> (tre turni senza salita).</li>' +
      '<li><b>BLOCCO JOLLY</b>: ogni tanto in una riga nuova arriva un blocco arcobaleno; si trascina <b>sopra gli altri</b> e riempie un buco qualsiasi della sua riga, in ogni modalit&agrave;. In <b>SCIVOLAMENTO</b> passa sopra e non trascina i pezzi appoggiati sopra di lui. Se per&ograve; &egrave; <b>ghiacciato</b> vale come gli altri blocchi: prima rompi il ghiaccio, poi torna a passare sopra.</li>' +
      '<li><b>BLOCCO BUSSOLA</b>: l&rsquo;altra met&agrave; dei blocchi speciali &egrave; blu con <b>quattro frecce dorate</b> (su, gi&ugrave;, destra e sinistra). <b>Segue il percorso libero</b>: si trascina nelle <b>quattro direzioni</b>, <b>solo attraverso il vuoto</b>, e in una mossa pu&ograve; arrivare ovunque lungo un percorso libero, anche girando intorno agli altri blocchi. Non passa sopra gli altri blocchi. Dove lo lasci poi <b>cade nel vuoto</b> come gli altri blocchi, fino al primo appoggio: non resta mai sospeso. Per questo non pu&ograve; fermarsi dove sotto non c&rsquo;&egrave; appoggio, se ricadrebbe al suo posto: la copia si spegne e la mossa non vale. In <b>SCIVOLAMENTO</b> non trascina i pezzi sopra di lui. Da <b>ghiacciato</b> vale come un blocco normale.</li>' +
      '<li><b>SCIVOLAMENTO</b> (la modalit&agrave; omonima): quando sposti un pezzo, i <b>pezzi interi appoggiati</b> sopra di lui si spostano con lui, a cascata, riga dopo riga. Ogni riga si ferma al primo ostacolo della sua riga: se un pezzo sopra pu&ograve; fare solo una casella, si ferma l&igrave; mentre il pezzo scelto continua.</li>' +
      '<li><b>SERIE E MEDAGLIE</b>: giocare ogni giorno fa crescere la serie e regala bonus; le medaglie restano per sempre, anche azzerando i record.</li>' +
      '<li><b>MODALITA</b>: <b>CLASSICA</b> va avanti finch\u00e9 la pila non tocca il soffitto; <b>ATTACCO 2:00</b> ha due minuti di orologio, poi si chiude e conta il punteggio; la <b>SFIDA DEL GIORNO</b> segue le regole di ATTACCO ma ha un tentativo al giorno. I record sono separati.</li>' +
      '<li><b>MISSIONI DEL GIORNO</b>: tre traguardi che restano uguali fino a mezzanotte (righe da chiudere, combo, punti in una partita, scintille...). Ognuno mette subito <b>+1 MARTELLO o RAZZO</b> nel portachiavi: si controllano dal menu, nella riga <b>MISSIONI DEL GIORNO</b>.</li>' +
      '<li>Mentre giochi, sotto il punteggio c&rsquo;&egrave; una riga che dice <b>quanto manca al record</b>; quando lo superi diventa <b>RECORD BATTUTO</b> e parte il banner.</li>' +
      '<li>I <b>RECORD</b> si possono azzerare da <b>STATISTICHE</b> &rarr; <b>AZZERA I RECORD</b>: chiede conferma e cancella solo i primati delle tre modalit&agrave;, non le partite giocate.</li>' +
      '<li><b>SFIDA DEL GIORNO</b>: un tentativo al giorno, stesso regolamento di ATTACCO. Raggiungi l&rsquo;obiettivo di punti e vinci <b>+1 MARTELLO o RAZZO</b>: resta nel portachiavi e lo ritrovi nelle partite successive (fino a 9 per tipo).</li>' +
      '<li><b>TEMPO IN ATTACCO</b>: ogni riga chiusa restituisce secondi. <b>Una riga +2s</b>, <b>doppia +5s</b>, <b>tripla +8s</b>, <b>quadrupla +11s</b>, <b>cinque o pi\u00f9 +14s</b> (si ferma a 9:59). Le chiusure a catena danno il bonus a ogni giro.</li>' +
      '<li>Pi\u00f9 righe insieme o a catena = <b>combo</b> fino a x4.</li>' +
      '<li>Se la pila <b>tocca il soffitto</b> la partita finisce, a meno che in tavola ci sia un <b>BLOCCO SCINTILLA</b>: si accende e brucia le <b>due righe in alto e le due in basso</b>, la pila scende di quattro righe e si continua.</li>' +
      '</ul>' +
      '<button class="btn primary" data-act="back">HO CAPITO</button>'
    );
  }

  // sfida del giorno: si consuma il tentativo appena parte, cosi' non si
  // puo' rigiocare finche' non esce il risultato che piace
  function startDaily() {
    var d = dailyCfg();
    if (S.daily.played) {
      showToast(S.daily.won
        ? 'SFIDA DI OGGI GIA VINTA \u00b7 torna domani'
        : 'SFIDA DI OGGI GIA GIOCATA \u00b7 torna domani');
      return;
    }
    S.daily.played = true;
    S.mode = 'daily';
    S.time = MODES.daily.time;
    saveStore();
    newGame();
    showToast('SFIDA DEL GIORNO \u00b7 obiettivo ' + d.target + ' punti');
  }

  function handleAct(act) {
    if (act === 'resume') { hideSheet(); ensurePlayable(); return; }
    if (act === 'pause') { showPause(); return; }
    if (act === 'daily') {
      if (S.hasGame && !S.over) { showToast('Prima finisci la partita in corso'); return; }
      startDaily();
      return;
    }
    if (act === 'play') { newGame(); return; }
    if (act === 'new') {
      if (S.hasGame && !S.over) { showNewConfirm(); return; }
      newGame();
      return;
    }
    if (act === 'newYes') { newGame(); return; }
    if (act === 'help') { showHelp(); return; }
    if (act === 'stats') { showStats(); return; }
    if (act === 'medals') { showMedals(); return; }
    if (act === 'streak') { showStreak(); return; }
    if (act === 'music') { musicSet(!S.music); showSettings(); return; }
    if (act === 'resetAsk') { showResetConfirm(); return; }
    if (act === 'resetYes') { resetRecords(); return; }
    if (act === 'missions') { showMissions(); return; }
    if (act === 'mode') { showModePick(); return; }
    if (act === 'pickclassic') { askMode('classic'); return; }
    if (act === 'pickattack') { askMode('attack'); return; }
    if (act === 'pickslide') { askMode('slide'); return; }
    if (act === 'modeYes') { setMode(pendingMode); return; }
    if (act === 'back' || act === 'menu') { showMenu(); return; }
    if (act === 'settings') { showSettings(); return; }
    if (act === 'sound') {
      S.sound = !S.sound;
      saveStore();
      if (S.sound) beep(660, 0.08, 'triangle', 0.05);
      showSettings();
      return;
    }
    if (act === 'vibe') {
      S.vibe = !S.vibe;
      saveStore();
      // conferma: vibra solo quando la si accende
      if (S.vibe) buzz(45);
      showSettings();
      return;
    }
    if (act === 'close') { if (!S.over) hideSheet(); }
  }

  // i due cursori delle impostazioni: si muovono dal vivo e il valore resta
  // scritto accanto; a fine corsa un suono (o la musica) fa da anteprima
  sheet.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || el.type !== 'range' || !el.dataset.vol) return;
    var v = Math.max(0, Math.min(1, (Number(el.value) || 0) / 100));
    if (el.dataset.vol === 'sfx') { S.vol = v; applySfxVol(); }
    else { S.mvol = v; applyMusicVol(); }
    var n = el.parentNode ? el.parentNode.querySelector('.vol-n') : null;
    if (n) n.textContent = Math.round(v * 100) + '%';
    saveStore();
  });
  sheet.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || el.type !== 'range' || !el.dataset.vol) return;
    if (el.dataset.vol === 'sfx') beep(680, 0.09, 'triangle', 0.05);
    else if (S.music) musicStart();
  });

  overlay.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-act]') : null;
    if (btn) { handleAct(btn.dataset.act); return; }
    if (e.target === overlay && !S.over) hideSheet();
  });

  $('btnMenu').addEventListener('click', function () { showMenu(); });
  if (pauseBtn) pauseBtn.addEventListener('click', showPause);

  powerEls.forEach(function (el) {
    el.addEventListener('click', function () { arm(el.dataset.pw); });
  });

  boardEl.addEventListener('pointerdown', onBoardDown);

  window.addEventListener('resize', function () { if (drag) drag.step = boardStep(); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('dblclick', function (e) { e.preventDefault(); });

  window.androidBack = function () {
    if (!overlay.classList.contains('hidden')) {
      if (S.over) { showMenu(); return true; }
      hideSheet();
      return true;
    }
    if (S.armed) { arm(S.armed); return true; }
    showMenu();
    return true;
  };

  // uscendo dall'app (o cambiando schermata) lo stato si salva comunque.
  // La musica si ferma quando l'app va in fondo e riparte al ritorno.
  window.addEventListener('pagehide', saveGame);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      saveGame();
      musicStop();
    } else {
      // al ritorno in primo piano il contesto puo' essere ancora in pausa:
      // si riprova a sbloccarlo e la musica riparte da sola
      resumeAudio();
      if (S.music && musicBooted) musicStart();
    }
  });
  // i browser bloccano l'audio prima di un tocco: si parte al primo tocco e
  // ogni tocco riprova a sbloccare il contesto
  document.addEventListener('pointerdown', bootMusic, { passive: true });
  document.addEventListener('touchstart', bootMusic, { passive: true });
  document.addEventListener('keydown', bootMusic);

  loadStore();
  var restored = loadGame();
  updateBest();
  renderHold();
  if (!restored) {
    paint();
    renderTimer();
    updateScore();
    updateCombo();
    renderPowers();
    renderLevel();
  }
  showMenu();

  // hook di debug (solo con #test nell'URL, utile per i test automatici)
  if (location.hash === '#test') {
    window.__pb = {
      S: S,
      T: T,
      idx: idx,
      COLS: COLS,
      ROWS: ROWS,
      MAX_PIECE: MAX_PIECE,
      newGame: newGame,
      saveGame: saveGame,
      loadGame: loadGame,
      rowProfile: rowProfile,
      levelFor: levelFor,
      menu: showMenu,
      rise: addRisingRow,
      riseAnimated: addRisingRowAnimated,
      gravity: settleAll,
      drop: dropPiece,
      commitMove: commitMove,
      resolve: resolveRows,
      fullRows: fullRows,
      commit: commitMove,
      checkDead: checkDead,
      reindex: reindex,
      paint: paint,
      bars: function () { return S.bars; },
      settlePlan: planSettle,
      fallDist: fallDistance,
      makeRow: makeRowParts,
      spark: placeSpark,
      sparkRescue: sparkRescue,
      sparkBlast: sparkBlast,
      flushSpark: flushSpark,
      nextLevelAt: nextLevelAt,
      grantBonus: grantBonus,
      awardBonus: awardBonus,
      renderPowers: renderPowers,
      renderHold: renderHold,
      usePower: usePower,
      gameOver: gameOver,
      detonateSpark: detonateSpark,
      tapSpark: tapSpark,
      buzz: buzz,
      vibeClear: vibeClear,
      dailyCfg: dailyCfg,
      startDaily: startDaily,
      missionsCfg: missionsCfg,
      missionHit: missionHit,
      missionsToday: missionsToday,
      showMissions: showMissions,
      showStats: showStats,
      showMedals: showMedals,
      showStreak: showStreak,
      showPause: showPause,
      showSettings: showSettings,
      MEDALS: MEDAL_DEFS,
      checkMedals: checkMedals,
      streakCheck: streakCheck,
      useHold: useHold,
      useHand: useHand,
      perfectClear: perfectClear,
      markSpecial: markSpecial,
      freeJolly: freeJolly,
      freeRoam: freeRoam,
      roamDrop: roamDrop,
      slideMates: slideMates,
      slideFree: slideFree,
      slideRows: slideRows,
      setMode: function (m) { S.mode = MODES[m] ? m : 'classic'; S.time = MODES[S.mode].time; },
      audioState: function () { return AC ? AC.state : 'none'; },
      musicSet: musicSet,
      musicStop: musicStop,
      musicOn: function () { return !!MUS.timer; },
      musicGain: function () { return MUS.gain ? MUS.gain.gain.value : 0; },
      sfxGain: function () { return master ? master.gain.value : 0; },
      showResetConfirm: showResetConfirm,
      resetRecords: resetRecords,
      renderGoal: renderGoal,
      histBlock: histBlock,
      recKey: recKey,
      arm: arm,
      usePower: usePower,
      fx: fx,
      sfx: {
        slide: sfxSlide, fall: sfxFall, rise: sfxRise, clear: sfxClear,
        bad: sfxBad, over: sfxOver
      },
      board: boardEl
    };
  }
})();
