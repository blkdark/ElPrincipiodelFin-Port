// El Principio del Fin (1994 BASS Software) - Native HTML5/Android Port Engine
(function () {
  "use strict";

  const ASSETS = window.EPDF_ASSETS;
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;

  // UI Elements for Touch / Mobile ergonomics
  const statusTextEl = document.getElementById("touch-status-text");
  const btnRecAction = document.getElementById("btn-rec-action");
  const btnSkip = document.getElementById("btn-skip");
  const sportsControlsEl = document.getElementById("sports-controls");
  const btnLeft = document.getElementById("btn-sport-left");
  const btnRight = document.getElementById("btn-sport-right");
  const btnSpace = document.getElementById("btn-sport-space");

  // Preload all decoded GGP images
  const IMG_CACHE = {};
  function preloadAllImages() {
    const promises = [];
    for (const [key, dataUrl] of Object.entries(ASSETS.images)) {
      promises.push(
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            IMG_CACHE[key.toUpperCase()] = img;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = dataUrl;
        })
      );
    }
    return Promise.all(promises);
  }

  // VGA 16-color standard palette (COMUN)
  const VGA_HEX = [
    "#000000", // 0 Black
    "#0000a2", // 1 Blue
    "#00a200", // 2 Green
    "#3d9ea6", // 3 Cyan
    "#eb9e00", // 4 Brown/Orange
    "#9e8e65", // 5 Tan
    "#a2a2a2", // 6 Light Gray
    "#555555", // 7 Dark Gray
    "#828282", // 8 Medium Gray
    "#5555ff", // 9 Light Blue
    "#55ff55", // 10 Light Green
    "#ffff55", // 11 Yellow
    "#ff0000", // 12 Red
    "#df0059", // 13 Magenta
    "#ffffff", // 14 White
    "#ffffff", // 15 Bright White
  ];

  // =========================================================================
  // SOUND ENGINE (WebAudio PC Speaker QuickBASIC PLAY Synthesizer)
  // =========================================================================
  let audioCtx = null;
  let soundEnabled = true;
  let currentSoundAbort = null;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playTone(freq, durationMs, vol = 0.18) {
    if (!soundEnabled) return Promise.resolve();
    ensureAudio();
    if (!audioCtx) return new Promise((r) => setTimeout(r, durationMs));
    return new Promise((resolve) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      const now = audioCtx.currentTime;
      const durSec = Math.max(0.02, durationMs / 1000);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + durSec);
      setTimeout(resolve, durationMs);
    });
  }

  function playUiBeep(freq = 880, ms = 35) {
    if (!soundEnabled) return;
    playTone(freq, ms, 0.09);
  }

  // Parse QuickBASIC PLAY strings (O0..O6, T32..255, L1..64, A..G[#+-], P1..64)
  async function playMML(mmlString, interruptible = true) {
    if (!soundEnabled || !mmlString) return;
    ensureAudio();
    const abortToken = { aborted: false };
    if (currentSoundAbort) currentSoundAbort.aborted = true;
    currentSoundAbort = abortToken;

    let octave = 3;
    let tempo = 120;
    let length = 4;
    const semitoneMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

    const tokens = mmlString.toUpperCase().match(/O\d+|T\d+|L\d+|P\d+|[A-G][#+\-]?/g) || [];
    for (const tok of tokens) {
      if (abortToken.aborted) break;
      if (tok.startsWith("O")) {
        octave = parseInt(tok.slice(1), 10);
      } else if (tok.startsWith("T")) {
        tempo = Math.max(32, parseInt(tok.slice(1), 10));
      } else if (tok.startsWith("L")) {
        length = Math.max(1, parseInt(tok.slice(1), 10));
      } else if (tok.startsWith("P")) {
        const pLen = parseInt(tok.slice(1), 10) || length;
        const dur = (240000 / tempo) / pLen;
        await new Promise((r) => setTimeout(r, Math.min(dur, 400)));
      } else {
        const noteChar = tok[0];
        let semi = semitoneMap[noteChar];
        if (tok.length > 1) {
          if (tok[1] === "#" || tok[1] === "+") semi += 1;
          else if (tok[1] === "-") semi -= 1;
        }
        const midi = (octave + 1) * 12 + semi;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const dur = Math.min((240000 / tempo) / length, 450);
        await playTone(freq, dur * 0.9);
      }
    }
  }

  function playSndFile(name) {
    const key = name.toUpperCase().replace(".SND", "").trim();
    if (ASSETS.snds[key]) {
      playMML(ASSETS.snds[key], true);
    }
  }

  // =========================================================================
  // GRAPHICS & TEXT HELPERS (640x480 VGA Mode 12h)
  // =========================================================================
  function drawImagePrefix(prefix, x, y, w, h) {
    const key = prefix.toUpperCase();
    const img = IMG_CACHE[key];
    if (img) {
      ctx.drawImage(img, Math.round(x), Math.round(y));
    }
  }

  function fillRectVGA(x1, y1, x2, y2, colorIdx) {
    ctx.fillStyle = VGA_HEX[colorIdx & 15] || "#000000";
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1) + 1;
    const rh = Math.abs(y2 - y1) + 1;
    ctx.fillRect(rx, ry, rw, rh);
  }

  function drawLineVGA(x1, y1, x2, y2, colorIdx) {
    ctx.strokeStyle = VGA_HEX[colorIdx & 15] || "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1 + 0.5, y1 + 0.5);
    ctx.lineTo(x2 + 0.5, y2 + 0.5);
    ctx.stroke();
  }

  // Print text at 1-based QuickBASIC LOCATE (row 1..30, col 1..80), 8x16 cell
  function qbLocatePrint(col, row, text, fgColorIdx = 15, bgColorIdx = null) {
    const x = (col - 1) * 8;
    const y = (row - 1) * 16;
    if (bgColorIdx !== null) {
      ctx.fillStyle = VGA_HEX[bgColorIdx & 15];
      ctx.fillRect(x, y, text.length * 8, 16);
    }
    ctx.fillStyle = VGA_HEX[fgColorIdx & 15] || "#ffffff";
    ctx.font = "bold 14px 'Courier New', monospace";
    ctx.textBaseline = "top";
    for (let i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x + i * 8, y + 1);
    }
  }

  // Print text at pixel coordinates (used for dialogs, status bar, descriptions)
  function drawPixelText(x, y, text, colorHex = "#ffffff", bgHex = null) {
    if (bgHex) {
      ctx.fillStyle = bgHex;
      ctx.fillRect(x, y, text.length * 8, 15);
    }
    ctx.fillStyle = colorHex;
    ctx.font = "bold 14px 'Courier New', monospace";
    ctx.textBaseline = "top";
    for (let i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x + i * 8, y + 1);
    }
  }

  // Split slash-delimited lines and draw centered around x=320 (like SUB_0x4694)
  function drawCenteredSlashText(slashText, startY = 150, colorHex = "#ffffff") {
    const lines = String(slashText).split("/");
    let y = startY;
    for (const line of lines) {
      const x = Math.round(320 - (line.length * 8) / 2);
      drawPixelText(x, y, line, colorHex);
      y += 16;
    }
  }

  // Status bar message in JMSPRG (row 24, centered inside black status box 21..336, y=363..387)
  function drawStatusBar(msg) {
    fillRectVGA(22, 363, 336, 387, 0);
    const clean = (msg || "").trim();
    if (clean) {
      const maxChars = 38;
      const clipped = clean.length > maxChars ? clean.slice(0, maxChars) : clean;
      const x = Math.round(179 - (clipped.length * 8) / 2);
      drawPixelText(x, 368, clipped, "#ffffff");
    }
    if (statusTextEl) {
      statusTextEl.textContent = clean || "Desliza o toca sobre el escenario o inventario";
    }
  }

  // Draw 3D button press/release effect (SUB_0xbd03 / SUB_0x3355)
  function drawButtonBevel(btnIdx, state) {
    const b = ASSETS.botones[btnIdx];
    if (!b) return;
    const [x1, y1, x2, y2] = b;
    if (state === "on") {
      // Depressed button: dark top/left, light bottom/right
      fillRectVGA(x1, y1, x2, y1 + 1, 7);
      fillRectVGA(x1, y1, x1 + 1, y2, 7);
      fillRectVGA(x1, y2 - 1, x2, y2, 15);
      fillRectVGA(x2 - 1, y1, x2, y2, 15);
    } else {
      // Released button: light top/left, dark bottom/right
      fillRectVGA(x1, y1, x2, y1 + 1, 15);
      fillRectVGA(x1, y1, x1 + 1, y2, 15);
      fillRectVGA(x1, y2 - 1, x2, y2, 7);
      fillRectVGA(x2 - 1, y1, x2, y2, 7);
    }
  }

  // =========================================================================
  // GAME STATE (JMSPRG + DEPORTES)
  // =========================================================================
  const VERB_NAMES = [
    "",
    "IR A",
    "COGER",
    "MIRAR",
    "USAR",
    "ABRIR",
    "PULSAR",
    "DAR",
    "HABLAR CON",
  ];
  const VERB_CODES = ["", "I", "C", "M", "U", "A", "P", "D", "H"];

  const state = {
    mode: "INTRO", // INTRO | GAME | MODAL | DIALOG | SPORTS | FIN
    pantalla: 1,
    roomBgOverride: null, // e.g. 'PANT2B_', 'CONLUZ_', 'ILUMIN_', 'PAN29B_', etc.
    roomOverlays: [], // persistent sprites painted in current room
    inventario: [], // array of item IDs (1..66)
    cogido: new Array(67).fill("N"), // 'S' or 'N' for 1..66
    activo: new Array(407).fill("S"), // 'S' or 'N' for 1..406
    flags: new Array(30).fill(0), // 1..25
    examenes: new Array(10).fill(0), // 1..9 (0=no, 1=yes, 2=just obtained)
    records: new Array(10).fill(-99), // 1..9 sports records
    primero: 0, // 0-based scroll index in inventario
    selectedVerb: 0, // 0..8
    highlightedVerb: 0, // 0..8
    firstObj: null, // for 2-object verbs USAR / DAR: { id, name, isInv }
    hoveredTarget: null, // { id, name, accion, isInv }
    numeroDialed: "",
    memoriaRedial: "",
    cheatActive: false,
  };

  // =========================================================================
  // MODAL / WAIT HELPERS
  // =========================================================================
  let modalClickResolver = null;
  let skipRequested = false;

  function waitForClickOrTimeout(timeoutMs = 0) {
    return new Promise((resolve) => {
      if (skipRequested) {
        resolve("skip");
        return;
      }
      let timer = null;
      const done = (val) => {
        if (timer) clearTimeout(timer);
        modalClickResolver = null;
        resolve(val);
      };
      modalClickResolver = () => done("click");
      if (timeoutMs > 0) {
        timer = setTimeout(() => done("timeout"), timeoutMs);
      }
    });
  }

  // Show description / message box (SUB_0x4c87)
  async function showMessageBox(slashText) {
    const prevMode = state.mode;
    state.mode = "MODAL";
    const saved = ctx.getImageData(155, 141, 330, 146);
    drawImagePrefix("DESCRIP", 155, 141);
    drawCenteredSlashText(slashText, 155, "#ffffff");
    await waitForClickOrTimeout(0);
    ctx.putImageData(saved, 155, 141);
    state.mode = prevMode;
  }

  // Show NPC speech bubble (SUB_0x49cc)
  async function showSpeechBubble(slashText, useDescripBox = false) {
    const prevMode = state.mode;
    state.mode = "MODAL";
    if (useDescripBox) {
      const saved = ctx.getImageData(157, 143, 330, 146);
      drawImagePrefix("DESCRIP", 157, 143);
      drawCenteredSlashText(slashText, 154, "#ffffff");
      await waitForClickOrTimeout(0);
      ctx.putImageData(saved, 157, 143);
    } else {
      const saved = ctx.getImageData(155, 134, 334, 155);
      drawImagePrefix("DIAL1_", 157, 136);
      drawImagePrefix("DIAL2_", 157, 150);
      drawImagePrefix("DIAL3_", 157, 182);
      drawCenteredSlashText(slashText, 146, "#ffffff");
      await waitForClickOrTimeout(0);
      ctx.putImageData(saved, 155, 134);
    }
    state.mode = prevMode;
  }

  // =========================================================================
  // MODULE 1: INTRO SEQUENCE (INTRO.EXE)
  // =========================================================================
  async function runIntroSequence() {
    state.mode = "INTRO";
    skipRequested = false;
    if (btnSkip) {
      btnSkip.style.display = "inline-block";
      btnSkip.textContent = "Saltar Intro ⏭";
    }
    if (sportsControlsEl) sportsControlsEl.style.display = "none";

    async function introSpeech(text, speaker, secs) {
      if (skipRequested) return;
      drawStatusBar(text.replace(/\//g, " "));
      const savedBubble = ctx.getImageData(51, 21, 345, 125);
      drawImagePrefix("BOCAD_", 51, 21);
      // Draw text inside BOCAD_ (centered around x=223, y=42)
      const lines = text.split("/");
      let ty = 42 + Math.max(0, (4 - lines.length) * 8);
      for (const ln of lines) {
        const tx = Math.round(223 - (ln.length * 8) / 2);
        drawPixelText(tx, ty, ln, "#000000");
        ty += 16;
      }
      // Animate speaker mouth or fairy wings for up to `secs` seconds or until tap
      const steps = Math.max(2, secs * 3);
      for (let i = 0; i < steps; i++) {
        if (skipRequested) break;
        if (speaker === "H") {
          if (i % 2 === 0) {
            drawImagePrefix("BOCA1_", 98, 205);
            playUiBeep(150, 45);
          } else {
            drawImagePrefix("CALLEJ", 0, 0);
            drawImagePrefix("BOCAD_", 51, 21);
          }
          // Re-render text if needed
          let rty = 42 + Math.max(0, (4 - lines.length) * 8);
          for (const ln of lines) {
            drawPixelText(Math.round(223 - (ln.length * 8) / 2), rty, ln, "#000000");
            rty += 16;
          }
          if (i % 2 === 0) drawImagePrefix("BOCA1_", 98, 205);
        } else if (speaker === "R") {
          drawImagePrefix(i % 2 === 0 ? "HADA2_" : "HADA1_", 420, 29);
          if (i % 2 === 0) playUiBeep(520, 40);
        }
        const res = await waitForClickOrTimeout(280);
        if (res === "click" || res === "skip") break;
      }
      ctx.putImageData(savedBubble, 51, 21);
    }

    // 1. Presentation Screen
    drawImagePrefix("PRESEN", 0, 0);
    ensureAudio();
    if (!audioCtx || audioCtx.state === "suspended") {
      drawStatusBar("🔊 Toca la pantalla para activar el sonido e iniciar");
      await waitForClickOrTimeout(0);
      ensureAudio();
    }
    if (!skipRequested) {
      drawStatusBar("♪ Presentación - El Principio del Fin (1994 BASS Software) ♪");
      playSndFile("PRESEN");
      await waitForClickOrTimeout(4000);
    }

    if (!skipRequested) {
      // 2. Alley Screen + ROTUL7_
      drawImagePrefix("CALLEJ", 0, 0);
      const savedRot = ctx.getImageData(128, 386, 374, 86);
      drawImagePrefix("ROTUL7_", 128, 386);
      await waitForClickOrTimeout(2500);
      ctx.putImageData(savedRot, 128, 386);

      await introSpeech(
        "¡ OH ! ¡ NO ! ¡ POBRE DE MI !/¡ HAY QUE VER DONDE HE ACABADO !/¡ QUE HA SIDO DE MI VIDA !/¿HABRA ALGUIEN MAS DESDICHADO QUE YO?",
        "H",
        6
      );
    }

    if (!skipRequested) {
      const savedRot = ctx.getImageData(128, 386, 374, 86);
      drawImagePrefix("ROTUL6_", 128, 386);
      await waitForClickOrTimeout(2000);
      ctx.putImageData(savedRot, 128, 386);

      await introSpeech(
        "¡ SI PUDIERA VOLVER ATRAS !/MI VIDA COMENZO A DESMORONARSE CUANDO YO/ESTUDIABA 3º DE B.U.P. CON LOS JESUITAS./MIS NOTAS NO FUERON DEMASIADO BUENAS...",
        "H",
        6
      );
    }

    if (!skipRequested) {
      // 3. Report Card (NOTA1_)
      drawImagePrefix("NOTA1_", 0, 0);
      await waitForClickOrTimeout(3500);

      // 4. Back to Alley + ROTUL3_
      drawImagePrefix("CALLEJ", 0, 0);
      const savedRot = ctx.getImageData(128, 386, 374, 86);
      drawImagePrefix("ROTUL3_", 128, 386);
      await waitForClickOrTimeout(2000);
      ctx.putImageData(savedRot, 128, 386);

      await introSpeech(
        "BUENO, NO FUERON NADA BUENAS.../ESE FUE EL PRINCIPIO DEL FIN.",
        "H",
        4
      );
    }

    if (!skipRequested) {
      // 5. Fairy Godmother Ricardina appears in a cloud!
      drawImagePrefix("NUBE", 417, 38);
      await waitForClickOrTimeout(700);
      drawImagePrefix("CALLEJ", 0, 0);
      drawImagePrefix("HADA1_", 420, 29);
      drawImagePrefix("ROTUL4_", 128, 386);
      await waitForClickOrTimeout(2000);

      await introSpeech(
        "¡ HOLA !/SOY RICARDINA, TU HADA MADRINA./TU HISTORIA ME HA CONMOVIDO Y VENGO A/CONCEDERTE TU DESEO.",
        "R",
        5
      );
      await introSpeech(
        "TE VOY A MANDAR 30 AÑOS ATRAS EN/EL TIEMPO Y VOLVERAS A SER/UN ALUMNO DE 3º DE B.U.P./ESTA VEZ APROVECHA EL TIEMPO.",
        "R",
        5
      );
      drawImagePrefix("ROTUL5_", 128, 386);
      await introSpeech(
        "DESCUIDA./ESTA VEZ APROBARE TODAS./SEA COMO SEA.",
        "H",
        4
      );
      await introSpeech("ESPERO QUE ASI SEA.", "R", 3);

      // Magic wand & cloud transformation
      drawImagePrefix("HADA3_", 392, 54);
      await waitForClickOrTimeout(500);
      drawImagePrefix("NUBE2_", 62, 177);
      drawImagePrefix("NUBE", 417, 38);
      await waitForClickOrTimeout(800);
      drawImagePrefix("RESER1_", 61, 176);
      drawImagePrefix("RESER2_", 411, 30);
      await waitForClickOrTimeout(1000);
    }

    if (!skipRequested) {
      // 6. Title Screen
      drawImagePrefix("TITULO", 0, 0);
      playSndFile("ALEGRIA");
      await waitForClickOrTimeout(3000);
    }

    if (btnSkip) btnSkip.style.display = "none";
    skipRequested = false;
    startMainGame();
  }

  // =========================================================================
  // MODULE 2: MAIN ADVENTURE ENGINE (jmsprg.exe)
  // =========================================================================
  function startMainGame() {
    state.mode = "GAME";
    drawImagePrefix("COMUN", 0, 0);
    drawButtonBevel(12, soundEnabled ? "on" : "off");
    renderRoom();
    renderInventory();
    drawStatusBar("Bienvenido a El Principio del Fin");
    updateTouchRecButton();
  }

  function renderRoom() {
    const bgName = state.roomBgOverride || `PANT${state.pantalla}_`;
    drawImagePrefix(bgName, 4, 3);
    for (const ov of state.roomOverlays) {
      drawImagePrefix(ov.name, ov.x, ov.y);
    }
  }

  function renderInventory() {
    fillRectVGA(59, 397, 584, 465, 1);
    for (let i = 0; i < 7; i++) {
      const idx = state.primero + i;
      if (idx >= 0 && idx < state.inventario.length) {
        const itemId = state.inventario[idx];
        drawImagePrefix(`OBJE${itemId}_`, i * 77 + 59, 397);
      }
    }
  }

  function hasItem(itemId) {
    return state.inventario.includes(itemId);
  }

  function addItem(itemId, allowRepeat = false) {
    if (!allowRepeat && state.cogido[itemId] === "S") {
      return "ALREADY_TAKEN_ONCE";
    }
    if (allowRepeat && hasItem(itemId)) {
      return "ALREADY_IN_INV";
    }
    if (!hasItem(itemId)) {
      state.inventario.push(itemId);
      playMML("O4 T180 L16 C E G O5 C", true);
    }
    state.cogido[itemId] = "S";
    if (state.inventario.length > 7) {
      state.primero = state.inventario.length - 7;
    }
    return "OK";
  }

  function removeItem(itemId) {
    const pos = state.inventario.indexOf(itemId);
    if (pos !== -1) {
      state.inventario.splice(pos, 1);
      if (state.primero > 0 && state.primero >= state.inventario.length) {
        state.primero = Math.max(0, state.inventario.length - 7);
      }
    }
  }

  // Condition Evaluator (SUB_0x1088)
  function checkConditions(conds) {
    for (const c of conds) {
      const type = c[0];
      if (type === "F") {
        if ((state.flags[c[1]] || 0) !== c[2]) return false;
      } else if (type === "M") {
        const exVal = state.examenes[c[1]] ? 1 : 0;
        if (exVal !== c[2]) return false;
      } else if (type === "P") {
        if (state.pantalla !== c[1]) return false;
      } else if (type === "NP") {
        if (state.pantalla === c[1]) return false;
      } else if (type === "NC") {
        if (state.cogido[c[1]] !== "N") return false;
      } else if (type === "C") {
        if (state.cogido[c[1]] !== "S") return false;
      } else if (type === "N") {
        if (hasItem(c[1])) return false;
      } else if (type === "E") {
        if (!hasItem(c[1])) return false;
      }
    }
    return true;
  }

  // Command Interpreter (SUB_0x5a06)
  async function executeActions(actions) {
    for (const act of actions) {
      const cmd = act[0];
      if (cmd === "E") {
        await showMessageBox(act[1]);
      } else if (cmd === "F") {
        state.flags[act[1]] = act[2];
      } else if (cmd === "F+") {
        state.flags[act[1]] = (state.flags[act[1]] || 0) + 1;
      } else if (cmd === "I") {
        state.pantalla = act[1];
        state.roomBgOverride = null;
        state.roomOverlays = [];
        renderRoom();
      } else if (cmd === "T") {
        state.pantalla = act[1];
        state.roomBgOverride = null;
        state.roomOverlays = [];
      } else if (cmd === "P") {
        const [, px, py, pw, ph, pname] = act;
        if (px === 0 && py === 0 && pw === 640 && ph === 480) {
          drawImagePrefix(pname, 0, 0);
        } else if (px === 4 && py === 3 && pw >= 630) {
          state.roomBgOverride = pname;
          state.roomOverlays = [];
          renderRoom();
        } else {
          state.roomOverlays.push({ x: px, y: py, w: pw, h: ph, name: pname });
          drawImagePrefix(pname, px, py);
        }
      } else if (cmd === "A" || cmd === "A*") {
        const res = addItem(act[1], cmd === "A*");
        if (res === "ALREADY_TAKEN_ONCE") {
          await showMessageBox("¡ YA HAS COGIDO TODO LO/QUE HABIA !");
          return;
        } else if (res === "ALREADY_IN_INV") {
          await showMessageBox("¡ ESO YA LO HAS COGIDO !");
          return;
        }
      } else if (cmd === "S") {
        removeItem(act[1]);
      } else if (cmd === "V") {
        renderInventory();
      } else if (cmd === "R") {
        state.activo[act[1]] = "S";
      } else if (cmd === "Q") {
        state.activo[act[1]] = "N";
      } else if (cmd === "C") {
        await performCoger(act[1]);
      } else if (cmd === "H") {
        await performHablar(act[1]);
      } else if (cmd === "L") {
        await runDialogue(ASSETS.dialogo, act[1], act[2], false);
      } else if (cmd === "LL") {
        playSndFile("TELEFONO");
        await showSpeechBubble("¿DIGA?", true);
        await runDialogue(ASSETS.telefono, act[1], act[2], true);
      } else if (cmd === "W") {
        await waitForClickOrTimeout(Math.min(act[1], 1500));
      } else if (cmd === "B") {
        qbLocatePrint(act[1], act[2], act[3], 15, 0);
      } else if (cmd === "NEGRO") {
        fillRectVGA(4, 3, 636, 297, 0);
      } else if (cmd === "REST") {
        drawImagePrefix("COMUN", 0, 0);
        drawButtonBevel(12, soundEnabled ? "on" : "off");
        renderRoom();
        renderInventory();
      } else if (cmd === "TOCAR") {
        await playMML(ASSETS.snds[act[1].toUpperCase()] || "", true);
      } else if (cmd === "M") {
        const exId = act[1];
        if (!state.examenes[exId]) {
          state.examenes[exId] = 2; // Blink new exam
        }
        await showExamsModal();
        if (allExamsPassed()) {
          await showMessageBox(
            "¡ YA TENGO TODOS LOS EXAMENES !/CREO QUE YA ES HORA DE/QUE ME VAYA A CASA..."
          );
        }
      } else if (cmd === "N") {
        await handlePhoneDigit(act[1]);
      } else if (cmd === "REDIAL") {
        if (!state.memoriaRedial) {
          await showMessageBox(
            "¡ NO HAY NINGUN NUMERO/EN LA MEMORIA DEL/TELEFONO !"
          );
        } else {
          state.numeroDialed = state.memoriaRedial;
          await dialPhoneNumber(state.numeroDialed);
        }
      } else if (cmd === "DXT") {
        await runSportsModule();
      } else if (cmd === "FIN") {
        await runFinSequence();
        return;
      }
    }
  }

  function allExamsPassed() {
    for (let i = 1; i <= 9; i++) {
      if (!state.examenes[i]) return false;
    }
    return true;
  }

  // Check FLAGS.DAT before executing any verb on an object (SUB_0x15ff)
  async function checkFlagsOverride(objId, verbCode) {
    for (const rule of ASSETS.flags_rules) {
      if (rule.obj === objId && rule.accion === verbCode) {
        if (checkConditions(rule.conds)) {
          await executeActions(rule.actions);
          return true;
        }
      }
    }
    return false;
  }

  // Check ACTUAR.DAT after HABLAR ("H") or MIRAR ("M") (SUB_0x0e7a)
  async function checkActuarRules(tipo, objId) {
    for (const rule of ASSETS.actuar) {
      if (rule.tipo === tipo && rule.obj === objId) {
        if (checkConditions(rule.conds)) {
          await executeActions(rule.actions);
          return true;
        }
      }
    }
    return false;
  }

  // Verb Implementations
  async function performIr(objId) {
    if (objId < 0) {
      await showMessageBox("¡ NO SE PUEDE IR AHI !");
      return;
    }
    if (await checkFlagsOverride(objId, "I")) return;
    const entry = ASSETS.mapa[objId];
    if (entry) {
      state.pantalla = entry.destino;
      state.roomBgOverride = null;
      state.roomOverlays = [];
      state.numeroDialed = "";
      renderRoom();
    } else {
      await showMessageBox("¡ NO SE PUEDE IR AHI !");
    }
  }

  async function performCoger(objId) {
    if (objId < 0) {
      await showMessageBox("¡ PERO SI YA LO TIENES !");
      return;
    }
    if (await checkFlagsOverride(objId, "C")) return;
    const acts = ASSETS.inventar[objId];
    if (acts) {
      await executeActions(acts);
    }
  }

  async function performMirar(objId) {
    if (await checkFlagsOverride(objId, "M")) return;
    if (objId > 0) {
      const obj = ASSETS.objetos[objId];
      if (obj) await showMessageBox(obj.descrip);
    } else if (objId < 0) {
      const inv = ASSETS.objinv[-objId];
      if (inv) await showMessageBox(inv.descrip);
    }
    await checkActuarRules("M", objId);
  }

  async function performAbrir(objId) {
    if (await checkFlagsOverride(objId, "A")) return;
    for (const rule of ASSETS.abrir) {
      if (rule.obj === objId && checkConditions(rule.conds)) {
        await executeActions(rule.actions);
        return;
      }
    }
    await showMessageBox("¡ ESO NO SE PUEDE ABRIR !");
  }

  async function performPulsar(objId) {
    if (await checkFlagsOverride(objId, "P")) return;
    for (const rule of ASSETS.empujar) {
      if (rule.obj === objId && checkConditions(rule.conds)) {
        await executeActions(rule.actions);
        return;
      }
    }
    await showMessageBox("¡ ESO NO SE PUEDE PULSAR !");
  }

  async function performUsar(obj1Id, obj2Id) {
    for (const rule of ASSETS.usos) {
      const matchDirect =
        rule.obj1 === obj1Id && rule.targets.includes(obj2Id);
      const matchReverse =
        rule.obj1 === obj2Id && rule.targets.includes(obj1Id);
      if ((matchDirect || matchReverse) && checkConditions(rule.conds)) {
        await executeActions(rule.actions);
        return;
      }
    }
    await showMessageBox("¡ ESO NO SE PUEDE USAR !");
  }

  async function performDar(obj1Id, obj2Id) {
    for (const rule of ASSETS.dar) {
      const match1 =
        (rule.obj1 === obj1Id || rule.obj1 === 0) &&
        rule.targets.includes(obj2Id);
      if (match1 && checkConditions(rule.conds)) {
        await executeActions(rule.actions);
        return;
      }
    }
    await showMessageBox("¡ ESO NO LO PUEDES HACER !");
  }

  async function performHablar(objId) {
    if (objId < 0) {
      await showMessageBox("¡ LOS OBJETOS NO HABLAN !");
      return;
    }
    if (await checkFlagsOverride(objId, "H")) return;
    for (const rule of ASSETS.hablar) {
      if (rule.obj === objId && checkConditions(rule.conds)) {
        await runDialogue(ASSETS.dialogo, rule.linea, objId, false);
        return;
      }
    }
    await showMessageBox("¡ NO SE LE PUEDE HABLAR !");
  }

  // =========================================================================
  // PHONE KEYPAD & DIALING (SUB_0x1cc1 & SUB_0x214e)
  // =========================================================================
  async function handlePhoneDigit(digit) {
    if (digit === -1) {
      state.numeroDialed = "";
      return;
    }
    // Play keypad beep
    playTone(440 + digit * 55, 110);
    state.numeroDialed += String(digit);
    drawStatusBar(`MARCANDO: ${state.numeroDialed}`);

    if (
      state.numeroDialed === "091" ||
      state.numeroDialed === "080" ||
      state.numeroDialed.length >= 6
    ) {
      const dialed = state.numeroDialed;
      state.memoriaRedial = dialed;
      state.numeroDialed = "";
      await dialPhoneNumber(dialed);
    }
  }

  async function dialPhoneNumber(numStr) {
    for (const rule of ASSETS.numeros) {
      if (rule.num === numStr && checkConditions(rule.conds)) {
        await executeActions(rule.actions);
        return;
      }
    }
    playSndFile("TELEFONO");
    const fmt =
      numStr.length === 6
        ? `${numStr.slice(0, 2)}-${numStr.slice(2, 4)}-${numStr.slice(4, 6)}`
        : numStr;
    await showMessageBox(`NO CONTESTA NADIE EN EL ${fmt}./HABRAN SALIDO.`);
  }

  // =========================================================================
  // DIALOGUE ENGINE (SUB_0x370f)
  // =========================================================================
  let dialogueChoiceResolver = null;

  async function runDialogue(table, startLine, npcObjId, isPhone) {
    const prevMode = state.mode;
    let curLine = startLine;

    while (curLine > 0 && curLine < table.length) {
      // Collect player options starting at curLine until cod === 1
      const options = [];
      let scan = curLine;
      while (scan < table.length && table[scan]) {
        options.push({ index: scan, ...table[scan] });
        if (table[scan].cod === 1) break;
        scan++;
      }
      if (options.length === 0) break;

      let chosen = null;
      // Check if single automatic '*' player line
      if (options.length === 1 && options[0].texto.startsWith("*")) {
        chosen = options[0];
        await showSpeechBubble(chosen.texto.slice(1), true);
      } else {
        // Show player choice menu on top of room using DIAL1_ / DIAL2_
        state.mode = "DIALOG";
        const saved = ctx.getImageData(155, 130, 335, 165);
        // Draw choice box
        const numOpts = options.length;
        const boxH = Math.max(70, numOpts * 24 + 28);
        fillRectVGA(157, 136, 486, 136 + boxH, 0);
        drawLineVGA(157, 136, 486, 136, 15);
        drawLineVGA(157, 136 + boxH, 486, 136 + boxH, 15);
        drawLineVGA(157, 136, 157, 136 + boxH, 15);
        drawLineVGA(486, 136, 486, 136 + boxH, 15);

        const optBounds = [];
        let oy = 146;
        for (let i = 0; i < options.length; i++) {
          const cleanTxt = options[i].texto.replace(/^\*/, "");
          const parts = cleanTxt.split("/");
          const yStart = oy;
          for (let p = 0; p < parts.length; p++) {
            const prefix = p === 0 ? `${i + 1}. ` : "   ";
            drawPixelText(165, oy, prefix + parts[p], "#ffff55");
            oy += 15;
          }
          oy += 4;
          optBounds.push({ y1: yStart - 2, y2: oy, opt: options[i] });
        }
        drawStatusBar("Elige una frase (o pulsa Cancelar / Clic Derecho)");
        if (btnRecAction) {
          btnRecAction.textContent = "❌ Cancelar Diálogo (Clic Der.)";
        }

        const pickIdx = await new Promise((resolve) => {
          dialogueChoiceResolver = (action) => resolve(action);
          state.currentDialogBounds = optBounds;
        });
        dialogueChoiceResolver = null;
        state.currentDialogBounds = null;
        ctx.putImageData(saved, 155, 130);

        if (pickIdx === -1) {
          // Cancelled dialogue with right-click
          break;
        }
        chosen = options[pickIdx];
        // Show player speaking their chosen line
        await showSpeechBubble(chosen.texto.replace(/^\*/, ""), true);
      }

      if (!chosen || chosen.sig === -1) {
        break;
      }

      // Now NPC speaks starting at chosen.sig (or scan + 1 if chosen.sig === 0)
      let npcLineIdx = chosen.sig > 0 ? chosen.sig : scan + 1;
      let endDialog = false;
      while (npcLineIdx > 0 && npcLineIdx < table.length && table[npcLineIdx]) {
        const npcLine = table[npcLineIdx];
        const isStar = npcLine.texto.startsWith("*");
        const cleanNpc = npcLine.texto.replace(/^\*/, "");
        await showSpeechBubble(cleanNpc, isStar || isPhone);

        if (npcLine.cod === -1) {
          // Conversation ends! If sig > 0, set Flag(sig) = 1!
          if (npcLine.sig > 0) {
            state.flags[npcLine.sig] = 1;
          }
          endDialog = true;
          break;
        } else if (npcLine.cod === 0) {
          // NPC continues speaking on next line (or sig if sig > 0)
          npcLineIdx = npcLine.sig > 0 ? npcLine.sig : npcLineIdx + 1;
        } else {
          // cod === 1: NPC finished speaking, player's turn next!
          if (npcLine.sig === -1) {
            endDialog = true;
          } else if (npcLine.sig > 0 && npcLine.sig < 30 && isPhone && npcLineIdx === 263) {
            // Special case in TELEFONO.DAT line 263: "*COMO DIGAS, JESUS./AQUI LE ESPERO./ADIOS.",13,1 sets Flag(13)=1 and ends!
            state.flags[npcLine.sig] = 1;
            endDialog = true;
          } else {
            curLine = npcLine.sig > 0 ? npcLine.sig : npcLineIdx + 1;
          }
          break;
        }
      }
      if (endDialog) break;
    }

    state.mode = prevMode;
    updateTouchRecButton();
    if (npcObjId > 0) {
      await checkActuarRules("H", npcObjId);
    }
  }

  // =========================================================================
  // EXAMS, INFO (ABOUT), SAVE/LOAD, AND EXIT MODALS
  // =========================================================================
  async function showExamsModal() {
    const prevMode = state.mode;
    state.mode = "MODAL";
    const saved = ctx.getImageData(166, 102, 307, 275);
    drawImagePrefix("EXAMS_", 166, 102);

    let blinkingIdx = -1;
    for (let i = 1; i <= 9; i++) {
      if (state.examenes[i] === 1) {
        drawImagePrefix("CHECK_", 191, 133 + i * 23);
      } else if (state.examenes[i] === 2) {
        blinkingIdx = i;
      }
    }

    if (blinkingIdx !== -1) {
      for (let b = 0; b < 3; b++) {
        drawImagePrefix("CHECK_", 191, 133 + blinkingIdx * 23);
        await waitForClickOrTimeout(220);
        fillRectVGA(191, 133 + blinkingIdx * 23, 210, 152 + blinkingIdx * 23, 0);
        await waitForClickOrTimeout(180);
      }
      drawImagePrefix("CHECK_", 191, 133 + blinkingIdx * 23);
      state.examenes[blinkingIdx] = 1;
    }

    await waitForClickOrTimeout(0);
    ctx.putImageData(saved, 166, 102);
    state.mode = prevMode;
  }

  async function showAboutModal() {
    const prevMode = state.mode;
    state.mode = "MODAL";
    const saved = ctx.getImageData(140, 122, 361, 236);
    drawImagePrefix("ABOUT_", 140, 122);
    await waitForClickOrTimeout(0);
    ctx.putImageData(saved, 140, 122);
    state.mode = prevMode;
  }

  // Save/Load Modal (PARTID1.GGP + localStorage)
  function getSavedSlots() {
    try {
      const raw = localStorage.getItem("epdf_saves_v1");
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return Array.from({ length: 10 }, () => ({ title: "VACIO", data: null }));
  }

  function saveSlotsToStorage(slots) {
    try {
      localStorage.setItem("epdf_saves_v1", JSON.stringify(slots));
    } catch (e) {}
  }

  async function showSaveLoadModal() {
    // Check if current room has temporary overlays or alternate screen where saving is blocked
    if (state.roomBgOverride) {
      await showMessageBox(
        "NO SE PUEDE GRABAR UNA/PARTIDA EN ESTE SITIO./VETE A OTRA PANTALLA/E INTENTALO DE NUEVO."
      );
      return;
    }

    const prevMode = state.mode;
    state.mode = "SAVELOAD";
    const saved = ctx.getImageData(140, 95, 365, 290);
    const slots = getSavedSlots();
    let selectedSlot = 0;

    function renderSaveLoadBox() {
      drawImagePrefix("PARTID", 140, 95);
      for (let i = 0; i < 10; i++) {
        const y = 152 + i * 21;
        const isSel = i === selectedSlot;
        if (isSel) {
          fillRectVGA(162, y - 1, 475, y + 14, 1);
        }
        const label = `${String(i + 1).padStart(2, " ")}. ${slots[i].title}`;
        drawPixelText(166, y, label, isSel ? "#ffff55" : "#ffffff");
      }
      drawStatusBar("Toca una ranura (1-10) y luego CARGAR, GRABAR o SALIR");
    }

    renderSaveLoadBox();

    while (true) {
      const action = await new Promise((resolve) => {
        state.saveLoadResolver = resolve;
      });
      state.saveLoadResolver = null;

      if (action.type === "slot") {
        selectedSlot = action.index;
        renderSaveLoadBox();
      } else if (action.type === "exit") {
        ctx.putImageData(saved, 140, 95);
        break;
      } else if (action.type === "load") {
        const slot = slots[selectedSlot];
        if (!slot || !slot.data || slot.title === "VACIO") {
          ctx.putImageData(saved, 140, 95);
          await showMessageBox("¡ PARTIDA NO VALIDA !");
          break;
        }
        const d = slot.data;
        state.pantalla = d.pantalla;
        state.roomBgOverride = null;
        state.roomOverlays = [];
        state.inventario = [...d.inventario];
        state.cogido = [...d.cogido];
        state.activo = [...d.activo];
        state.flags = [...d.flags];
        state.examenes = [...d.examenes];
        state.records = [...(d.records || new Array(10).fill(-99))];
        state.primero = 0;
        ctx.putImageData(saved, 140, 95);
        renderRoom();
        renderInventory();
        drawStatusBar(`PARTIDA CARGADA: ${slot.title}`);
        break;
      } else if (action.type === "save") {
        const defaultName =
          slots[selectedSlot].title !== "VACIO"
            ? slots[selectedSlot].title
            : `PARTIDA ${selectedSlot + 1}`;
        const title = window.prompt(
          "ESCRIBE EL TITULO DE LA PARTIDA:",
          defaultName
        );
        if (title && title.trim()) {
          slots[selectedSlot] = {
            title: title.trim().toUpperCase().slice(0, 26),
            data: {
              pantalla: state.pantalla,
              inventario: [...state.inventario],
              cogido: [...state.cogido],
              activo: [...state.activo],
              flags: [...state.flags],
              examenes: [...state.examenes],
              records: [...state.records],
            },
          };
          saveSlotsToStorage(slots);
          ctx.putImageData(saved, 140, 95);
          drawStatusBar(`PARTIDA GRABADA: ${slots[selectedSlot].title}`);
          break;
        } else {
          renderSaveLoadBox();
        }
      }
    }

    state.mode = prevMode;
  }

  // =========================================================================
  // MODULE 3: SPORTS MINI-GAMES (DEPORTES.EXE)
  // =========================================================================
  // Tests:
  // 0: Peso y Talla (PNDP4_)
  // 1: 1000m lisos (PNDP3_)
  // 2: 300m lisos  (PNDP2_)
  // 3: 100m lisos  (PNDP1_)
  // 4: Abdominales (PNDP7_)
  // 5: Detente     (PNDP5_)
  // 6: Brazos      (PNDP6_)
  // 7: Balón Med.  (PNDP8_)
  const sportsState = {
    weighed: false,
    peso: 72, // kg
    talla: 175, // cm
    completed: new Array(8).fill(false),
    marks: ["", "", "", "", "", "", "", ""],
    currentTest: 0,
    keyWaitResolver: null,
  };

  async function runSportsModule() {
    state.mode = "SPORTS";
    if (sportsControlsEl) sportsControlsEl.style.display = "flex";
    if (btnSkip) btnSkip.style.display = "none";

    if (!sportsState.weighed) {
      await runPesoTallaTest();
    } else {
      await showSportsFicha();
    }
  }

  async function sportsSpeech(linesArr, x = 435, y = 25) {
    for (const msg of linesArr) {
      drawStatusBar(msg);
      // Print inside top-right speech box of PNDP screens
      fillRectVGA(432, 16, 622, 112, 15);
      const words = msg.trim().split(/\s+/);
      let lines = [""];
      for (const w of words) {
        if ((lines[lines.length - 1] + " " + w).trim().length <= 18) {
          lines[lines.length - 1] = (lines[lines.length - 1] + " " + w).trim();
        } else {
          lines.push(w);
        }
      }
      let ty = 22;
      for (const ln of lines.slice(0, 5)) {
        drawPixelText(438, ty, ln, "#000000");
        ty += 16;
      }
      await waitForClickOrTimeout(2200);
    }
  }

  function waitSportInput(timeoutMs = 150) {
    return new Promise((resolve) => {
      let timer = setTimeout(() => {
        sportsState.keyWaitResolver = null;
        resolve(null);
      }, timeoutMs);
      sportsState.keyWaitResolver = (key) => {
        clearTimeout(timer);
        sportsState.keyWaitResolver = null;
        resolve(key);
      };
    });
  }

  async function runPesoTallaTest() {
    sportsState.currentTest = 0;
    drawImagePrefix("PNDP4_", 0, 0);
    await sportsSpeech([
      "¡Vamos a pesarnos! ¡Caramba! ¡Qué gordos estamos! ¿eh?",
      "Puedes reducir peso pulsando IZD-DER y ESPACIO para fijar.",
    ]);

    let peso = 92;
    let lastKey = "";
    while (true) {
      fillRectVGA(150, 205, 220, 228, 0);
      drawPixelText(156, 209, `${peso} KG`, "#55ff55");
      drawStatusBar(`PESO ACTUAL: ${peso} kg — Alterna ◀ IZD / DER ▶ y pulsa ESPACIO`);
      const k = await waitSportInput(200);
      if (k === "SPACE") break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        peso = Math.max(55, peso - 1);
      }
    }
    sportsState.peso = peso;

    await sportsSpeech([
      "Y ahora... ¡Vamos a tallarnos!",
      "Puedes ganar talla pulsando IZD-DER y ESPACIO para fijar.",
    ]);

    let talla = 155;
    lastKey = "";
    while (true) {
      fillRectVGA(150, 232, 220, 255, 0);
      drawPixelText(156, 236, `${talla} CM`, "#55ff55");
      drawStatusBar(`TALLA ACTUAL: ${talla} cm — Alterna ◀ IZD / DER ▶ y pulsa ESPACIO`);
      const k = await waitSportInput(200);
      if (k === "SPACE") break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        talla = Math.min(205, talla + 1);
      }
    }
    sportsState.talla = talla;
    sportsState.weighed = true;
    sportsState.completed[0] = true;
    sportsState.marks[0] = `${peso}kg/${talla}cm`;

    await sportsSpeech([
      "¡Ya está! Para cambiar de prueba elige la FICHA y pulsa sobre la prueba.",
    ]);
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function runRaceTest(testIdx, screenPrefix, title, distMeters) {
    sportsState.currentTest = testIdx;
    drawImagePrefix(screenPrefix, 0, 0);
    await sportsSpeech([
      `Hola amigos: Bienvenidos a la prueba de ${title}.`,
      "Para avanzar pulsa alternando ◀ IZD y DER ▶. ¡Preparados! ¡Listos! ¡Ya!",
    ]);

    let playerPos = 0;
    let aiPos = 0;
    const goal = distMeters === 100 ? 60 : distMeters === 300 ? 90 : 120;
    let lastKey = "";
    const startTime = performance.now();
    let frame = 1;

    while (playerPos < goal && aiPos < goal) {
      // Render track strip
      drawImagePrefix(screenPrefix, 0, 0);
      const px = Math.round(30 + (playerPos / goal) * 520);
      const ax = Math.round(30 + (aiPos / goal) * 520);
      frame = (frame % 10) + 1;
      if (testIdx === 1) {
        // 1000m uses TMBTTD_ / TMBTUD_ / TMBTDD_
        drawImagePrefix("TMBTUD_", px, 75);
        drawImagePrefix("TMBTDD_", ax, 105);
      } else {
        drawImagePrefix(`CO1-${frame}_`, px, 50);
        drawImagePrefix(`CO2-${frame}_`, ax, 95);
      }
      const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);
      fillRectVGA(150, 205, 225, 250, 0);
      drawPixelText(154, 210, `${elapsed}s`, "#55ff55");
      drawStatusBar(`${title}: ${Math.round((playerPos / goal) * 100)}% (${elapsed}s) — Alterna ◀ IZD / DER ▶`);

      const k = await waitSportInput(110);
      aiPos += 0.65;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        playerPos += 1.6;
      }
    }

    const totalSec = ((performance.now() - startTime) / 1000).toFixed(2);
    sportsState.completed[testIdx] = true;
    sportsState.marks[testIdx] = `${totalSec}s`;
    if (playerPos >= aiPos) {
      playSndFile("BRAVO");
      await sportsSpeech(["¡Has ganado! ¡Gran marca!"]);
    } else {
      await sportsSpeech(["Has llegado a meta. Prueba completada."]);
    }
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function runAbdominalesTest() {
    sportsState.currentTest = 4;
    drawImagePrefix("PNDP7_", 0, 0);
    await sportsSpeech([
      "Hola amigos: Bienvenidos a la prueba de abdominales.",
      "Pulsa alternando ◀ IZD / DER ▶ para hacer repeticiones y ESPACIO para terminar.",
    ]);

    let reps = 0;
    let lastKey = "";
    const sprites = ["ABDABJ_", "ABDCAB_", "ABDCAR_", "ABDARR_"];
    const start = performance.now();

    while (performance.now() - start < 15000) {
      drawImagePrefix("PNDP7_", 0, 0);
      drawImagePrefix(sprites[reps % 4], 125, 45);
      fillRectVGA(150, 205, 220, 230, 0);
      drawPixelText(156, 209, `${reps}`, "#55ff55");
      const rem = Math.max(0, Math.ceil((15000 - (performance.now() - start)) / 1000));
      drawStatusBar(`ABDOMINALES: ${reps} (${rem}s) — Alterna ◀ IZD / DER ▶ o ESPACIO`);

      const k = await waitSportInput(150);
      if (k === "SPACE" && reps >= 5) break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        reps++;
      }
    }

    sportsState.completed[4] = true;
    sportsState.marks[4] = `${reps} rep`;
    await sportsSpeech([`Como esto es un juego no me engañas... Has hecho ${reps}.`]);
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function runDetenteTest() {
    sportsState.currentTest = 5;
    drawImagePrefix("PNDP5_", 0, 0);
    await sportsSpeech([
      "Hola amigos: Bienvenidos a la prueba de detente (salto vertical).",
      "Alterna ◀ IZD / DER ▶ para coger impulso y pulsa ESPACIO para saltar.",
    ]);

    let power = 35;
    let lastKey = "";
    while (true) {
      drawImagePrefix("PNDP5_", 0, 0);
      drawImagePrefix("DETSUE_", 195, 115);
      fillRectVGA(150, 205, 220, 230, 0);
      drawPixelText(156, 209, `${power} CM`, "#55ff55");
      drawStatusBar(`IMPULSO: ${power} cm — Alterna ◀ IZD / DER ▶ y pulsa ESPACIO para saltar`);
      const k = await waitSportInput(180);
      if (k === "SPACE") break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        power = Math.min(98, power + 3);
      }
    }

    drawImagePrefix("PNDP5_", 0, 0);
    drawImagePrefix("DETTIO_", 195, Math.max(30, 115 - power / 2));
    playSndFile("BRAVO");
    await waitForClickOrTimeout(1200);

    sportsState.completed[5] = true;
    sportsState.marks[5] = `${power} cm`;
    await sportsSpeech([`¡Salto de ${power} cm registrado!`]);
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function runBrazosTest() {
    sportsState.currentTest = 6;
    drawImagePrefix("PNDP6_", 0, 0);
    await sportsSpeech([
      "Hola amigos: Bienvenidos a la prueba de flexión de brazos.",
      "Mantén el esfuerzo alternando ◀ IZD / DER ▶ y pulsa ESPACIO para terminar.",
    ]);

    let secs = 0;
    let effort = 50;
    let lastKey = "";
    const sprites = ["BRZARR_", "BRZCAR_", "BRZCAB_", "BRZABJ_"];

    while (effort > 0 && secs < 60) {
      drawImagePrefix("PNDP6_", 0, 0);
      const spIdx = effort > 60 ? 0 : effort > 35 ? 1 : effort > 15 ? 2 : 3;
      drawImagePrefix(sprites[spIdx], 210, 35);
      fillRectVGA(150, 205, 220, 230, 0);
      drawPixelText(156, 209, `${secs.toFixed(1)}s`, "#55ff55");
      drawStatusBar(`BRAZOS: ${secs.toFixed(1)}s — Alterna ◀ IZD / DER ▶ para aguantar o ESPACIO`);

      const k = await waitSportInput(150);
      secs += 0.4;
      effort -= 3;
      if (k === "SPACE" && secs >= 2) break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        effort = Math.min(100, effort + 9);
      }
    }

    sportsState.completed[6] = true;
    sportsState.marks[6] = `${secs.toFixed(1)}s`;
    await sportsSpeech(["¡Otro más para la colección! ¡¡ALELUYA!!"]);
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function runBalonMedicinalTest() {
    sportsState.currentTest = 7;
    drawImagePrefix("PNDP8_", 0, 0);
    await sportsSpeech([
      "Hola amigos: Bienvenidos a la prueba de balón medicinal.",
      "Alterna ◀ IZD / DER ▶ para hacer fuerza y pulsa ESPACIO para lanzar.",
    ]);

    let force = 4.0;
    let lastKey = "";
    while (true) {
      drawImagePrefix("PNDP8_", 0, 0);
      drawImagePrefix("BLMCB_", 55, 110);
      fillRectVGA(150, 205, 225, 230, 0);
      drawPixelText(154, 209, `${force.toFixed(2)}m`, "#55ff55");
      drawStatusBar(`FUERZA: ${force.toFixed(2)}m — Alterna ◀ IZD / DER ▶ y pulsa ESPACIO para lanzar`);
      const k = await waitSportInput(160);
      if (k === "SPACE") break;
      if ((k === "LEFT" && lastKey !== "LEFT") || (k === "RIGHT" && lastKey !== "RIGHT")) {
        lastKey = k;
        force = Math.min(14.5, force + 0.35);
      }
    }

    // Animate ball flight
    for (let t = 0; t <= 20; t++) {
      drawImagePrefix("PNDP8_", 0, 0);
      drawImagePrefix("BLMSB_", 55, 110);
      const bx = 75 + (t / 20) * (force * 28);
      const by = 115 - Math.sin((t / 20) * Math.PI) * 75;
      drawImagePrefix("BLMBL_", bx, by);
      await new Promise((r) => setTimeout(r, 35));
    }

    sportsState.completed[7] = true;
    sportsState.marks[7] = `${force.toFixed(2)}m`;
    await sportsSpeech(["     Vale. Lanzamiento registrado."]);
    await checkAllSportsDone();
    await showSportsFicha();
  }

  async function checkAllSportsDone() {
    if (sportsState.completed.every(Boolean) && !state.examenes[7]) {
      state.examenes[7] = 2;
      playSndFile("BRAVO");
      await showExamsModal();
    }
  }

  async function showSportsFicha() {
    state.mode = "SPORTS_FICHA";
    drawImagePrefix("FICHA_", 188, 200);
    // Overlay checkmarks/marks on FICHA_ rows
    const rowY = [225, 286, 314, 342, 370, 398, 426, 454];
    for (let i = 0; i < 8; i++) {
      if (sportsState.completed[i]) {
        drawPixelText(200, rowY[i], "OK " + sportsState.marks[i], "#ffff55", "#000000");
      }
    }
    drawStatusBar("FICHA DE DEPORTE: Toca una prueba en la tabla o FIN PRUEBAS para salir");
  }

  // =========================================================================
  // MODULE 4: ENDING SEQUENCE (FIN.EXE)
  // =========================================================================
  async function runFinSequence() {
    state.mode = "FIN";
    if (sportsControlsEl) sportsControlsEl.style.display = "none";
    fillRectVGA(0, 0, 639, 479, 0);
    drawImagePrefix("ROTUL1_", 126, 191);
    playSndFile("ALEGRIA");
    await waitForClickOrTimeout(3000);

    for (let i = 0; i <= 6; i++) {
      drawImagePrefix(`FIN${i}_`, 0, 0);
      await waitForClickOrTimeout(3500);
    }

    fillRectVGA(0, 0, 639, 479, 0);
    drawImagePrefix("ROTUL2_", 66, 160);
    playSndFile("ALEGRIA");
    drawStatusBar("¡ENHORABUENA! Has completado EL PRINCIPIO DEL FIN (1994 BASS Software)");
    await waitForClickOrTimeout(6000);
  }

  // =========================================================================
  // UNIFIED INPUT & TOUCH HANDLER (640x480 Canvas + Touch Action Bar)
  // =========================================================================
  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(639, Math.round(((clientX - rect.left) / rect.width) * 640)));
    const y = Math.max(0, Math.min(479, Math.round(((clientY - rect.top) / rect.height) * 480)));
    return { x, y };
  }

  function findTargetAt(x, y) {
    // 1. Check Scene Area (y <= 298)
    if (y >= 3 && y <= 298) {
      for (let i = 1; i <= 406; i++) {
        const o = ASSETS.objetos[i];
        if (
          o &&
          o.pantalla === state.pantalla &&
          state.activo[i] === "S" &&
          x >= o.x1 &&
          x <= o.x2 &&
          y >= o.y1 &&
          y <= o.y2
        ) {
          return { id: o.id, name: o.nombre, accion: o.accion, isInv: false };
        }
      }
    }
    // 2. Check Inventory Area (y: 397..463, x: 59..584)
    if (y >= 397 && y <= 463 && x >= 59 && x <= 584) {
      const slot = Math.floor((x - 59) / 77);
      const offsetInSlot = (x - 59) % 77;
      if (slot >= 0 && slot < 7 && offsetInSlot <= 56) {
        const invIdx = state.primero + slot;
        if (invIdx >= 0 && invIdx < state.inventario.length) {
          const itemId = state.inventario[invIdx];
          const item = ASSETS.objinv[itemId];
          if (item) {
            return { id: -itemId, name: item.nombre, accion: 3, isInv: true };
          }
        }
      }
    }
    return null;
  }

  function findButtonAt(x, y) {
    for (let i = 1; i <= 19; i++) {
      if (i >= 13 && i <= 15) continue; // Save/load modal buttons
      if (i === 18) continue; // Exams modal button
      const b = ASSETS.botones[i];
      if (b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) {
        return i;
      }
    }
    return 0;
  }

  function setHighlightedVerb(vIdx) {
    if (state.highlightedVerb === vIdx) return;
    if (state.highlightedVerb >= 1 && state.highlightedVerb <= 8 && state.highlightedVerb !== state.selectedVerb) {
      drawButtonBevel(state.highlightedVerb, "off");
    }
    state.highlightedVerb = vIdx;
    if (vIdx >= 1 && vIdx <= 8) {
      drawButtonBevel(vIdx, "on");
    }
  }

  function selectVerb(vIdx) {
    if (state.selectedVerb >= 1 && state.selectedVerb <= 8) {
      drawButtonBevel(state.selectedVerb, "off");
    }
    state.selectedVerb = vIdx;
    state.firstObj = null;
    if (vIdx >= 1 && vIdx <= 8) {
      playUiBeep(660, 25);
      drawButtonBevel(vIdx, "on");
      drawStatusBar(VERB_NAMES[vIdx]);
    } else {
      drawStatusBar("");
    }
  }

  function updateTouchRecButton() {
    if (!btnRecAction) return;
    if (state.mode === "DIALOG") {
      btnRecAction.textContent = "❌ Cancelar Diálogo (Clic Der.)";
      btnRecAction.disabled = false;
      return;
    }
    if (state.mode !== "GAME") {
      btnRecAction.textContent = "⚡ Continuar";
      btnRecAction.disabled = false;
      return;
    }
    const t = state.hoveredTarget;
    if (t) {
      const recVerb = VERB_NAMES[t.accion] || "MIRAR";
      btnRecAction.textContent = `⚡ ${recVerb} ${t.name}`;
      btnRecAction.disabled = false;
    } else {
      btnRecAction.textContent = "⚡ Desliza sobre un objeto para acción rápida";
      btnRecAction.disabled = true;
    }
  }

  function handlePointerMove(x, y) {
    if (state.mode !== "GAME") return;
    const t = findTargetAt(x, y);
    state.hoveredTarget = t;

    if (t) {
      // Highlight recommended action if no verb is locked
      if (state.selectedVerb === 0) {
        setHighlightedVerb(t.accion);
        drawStatusBar(t.name);
      } else if (state.selectedVerb === 4 && state.firstObj) {
        drawStatusBar(`USAR ${state.firstObj.name} CON ${t.name}`);
      } else if (state.selectedVerb === 7 && state.firstObj) {
        drawStatusBar(`DAR ${state.firstObj.name} A ${t.name}`);
      } else {
        drawStatusBar(`${VERB_NAMES[state.selectedVerb]} ${t.name}`);
      }
    } else {
      if (state.selectedVerb === 0) {
        setHighlightedVerb(0);
        // Check config buttons hover descriptions
        const b = findButtonAt(x, y);
        if (b === 11) drawStatusBar("CARGAR/GRABAR PARTIDAS EN DISCO");
        else if (b === 12) drawStatusBar(soundEnabled ? "SONIDO ACTIVADO" : "SONIDO DESACTIVADO");
        else if (b === 16) drawStatusBar("INFORMACION DEL JUEGO");
        else if (b === 17) drawStatusBar("VER EXAMENES CONSEGUIDOS");
        else if (b === 19) drawStatusBar("SALIR DEL JUEGO");
        else drawStatusBar("");
      } else if (state.firstObj) {
        const prep = state.selectedVerb === 4 ? "CON" : "A";
        drawStatusBar(`${VERB_NAMES[state.selectedVerb]} ${state.firstObj.name} ${prep}`);
      } else {
        drawStatusBar(VERB_NAMES[state.selectedVerb]);
      }
    }
    updateTouchRecButton();
  }

  async function executeVerbOnTarget(verbIdx, target) {
    if (!target) return;

    // 2-object verbs: USAR (4) and DAR (7)
    if ((verbIdx === 4 || verbIdx === 7) && !state.firstObj) {
      state.selectedVerb = verbIdx;
      drawButtonBevel(verbIdx, "on");
      state.firstObj = target;
      const prep = verbIdx === 4 ? "CON" : "A";
      drawStatusBar(`${VERB_NAMES[verbIdx]} ${target.name} ${prep}`);
      return;
    }

    const first = state.firstObj;
    selectVerb(0);
    setHighlightedVerb(0);

    if (verbIdx === 1) await performIr(target.id);
    else if (verbIdx === 2) await performCoger(target.id);
    else if (verbIdx === 3) await performMirar(target.id);
    else if (verbIdx === 4 && first) await performUsar(first.id, target.id);
    else if (verbIdx === 5) await performAbrir(target.id);
    else if (verbIdx === 6) await performPulsar(target.id);
    else if (verbIdx === 7 && first) await performDar(first.id, target.id);
    else if (verbIdx === 8) await performHablar(target.id);
  }

  async function handlePrimaryTap(x, y) {
    ensureAudio();

    if (modalClickResolver) {
      modalClickResolver();
      return;
    }

    if (state.mode === "DIALOG" && dialogueChoiceResolver) {
      if (state.currentDialogBounds) {
        for (let i = 0; i < state.currentDialogBounds.length; i++) {
          const b = state.currentDialogBounds[i];
          if (x >= 157 && x <= 486 && y >= b.y1 && y <= b.y2) {
            dialogueChoiceResolver(i);
            return;
          }
        }
      }
      return;
    }

    if (state.mode === "SAVELOAD" && state.saveLoadResolver) {
      // Check slots 1..10
      if (x >= 160 && x <= 478 && y >= 150 && y <= 362) {
        const idx = Math.floor((y - 150) / 21);
        if (idx >= 0 && idx < 10) {
          state.saveLoadResolver({ type: "slot", index: idx });
          return;
        }
      }
      // Buttons 13 (CARGAR), 14 (GRABAR), 15 (SALIR)
      const b13 = ASSETS.botones[13];
      const b14 = ASSETS.botones[14];
      const b15 = ASSETS.botones[15];
      if (x >= b13[0] && x <= b13[2] && y >= b13[1] && y <= b13[3]) {
        state.saveLoadResolver({ type: "load" });
      } else if (x >= b14[0] && x <= b14[2] && y >= b14[1] && y <= b14[3]) {
        state.saveLoadResolver({ type: "save" });
      } else if (x >= b15[0] && x <= b15[2] && y >= b15[1] && y <= b15[3]) {
        state.saveLoadResolver({ type: "exit" });
      }
      return;
    }

    if (state.mode === "SPORTS" || state.mode === "SPORTS_FICHA") {
      // Right-side buttons in DEPORTES: x=461..592
      // 1: FICHA (333..359), 2: EXAMENES (363..389), 3: REPETIR (393..419), 4: FIN PRUEBAS (423..449)
      if (x >= 461 && x <= 592) {
        if (y >= 333 && y <= 359) {
          await showSportsFicha();
          return;
        } else if (y >= 363 && y <= 389) {
          await showExamsModal();
          return;
        } else if (y >= 393 && y <= 419) {
          const cur = sportsState.currentTest;
          if (cur === 0) await showMessageBox("Ya te has pesado y tallado antes. Elige otra prueba.");
          else if (cur === 1) await runRaceTest(1, "PNDP3_", "1000m lisos", 1000);
          else if (cur === 2) await runRaceTest(2, "PNDP2_", "300m lisos", 300);
          else if (cur === 3) await runRaceTest(3, "PNDP1_", "100m lisos", 100);
          else if (cur === 4) await runAbdominalesTest();
          else if (cur === 5) await runDetenteTest();
          else if (cur === 6) await runBrazosTest();
          else if (cur === 7) await runBalonMedicinalTest();
          return;
        } else if (y >= 423 && y <= 449) {
          // FIN PRUEBAS -> Return to Gym in JMSPRG!
          if (sportsControlsEl) sportsControlsEl.style.display = "none";
          state.mode = "GAME";
          drawImagePrefix("COMUN", 0, 0);
          drawButtonBevel(12, soundEnabled ? "on" : "off");
          renderRoom();
          renderInventory();
          if (allExamsPassed()) {
            await showMessageBox(
              "¡ YA TENGO TODOS LOS EXAMENES !/CREO QUE YA ES HORA DE/QUE ME VAYA A CASA..."
            );
          }
          return;
        }
      }
      // If FICHA_ is open, check clicking on one of the 8 rows (x=189..330)
      if (state.mode === "SPORTS_FICHA" && x >= 189 && x <= 330) {
        if (y >= 201 && y <= 277) {
          await showMessageBox("Ya te has pesado y tallado antes. Elige otra prueba.");
        } else if (y >= 281 && y <= 307) {
          await runRaceTest(1, "PNDP3_", "1000m lisos", 1000);
        } else if (y >= 309 && y <= 335) {
          await runRaceTest(2, "PNDP2_", "300m lisos", 300);
        } else if (y >= 337 && y <= 363) {
          await runRaceTest(3, "PNDP1_", "100m lisos", 100);
        } else if (y >= 365 && y <= 391) {
          await runAbdominalesTest();
        } else if (y >= 393 && y <= 419) {
          await runDetenteTest();
        } else if (y >= 421 && y <= 447) {
          await runBalonMedicinalTest();
        } else if (y >= 449 && y <= 475) {
          await runBrazosTest();
        }
      }
      return;
    }

    if (state.mode !== "GAME") return;

    // Check UI Buttons (1..19)
    const btn = findButtonAt(x, y);
    if (btn >= 1 && btn <= 8) {
      selectVerb(btn);
      return;
    } else if (btn === 9) {
      // Scroll inventory left
      drawButtonBevel(9, "on");
      setTimeout(() => drawButtonBevel(9, "off"), 120);
      if (state.primero > 0) {
        state.primero--;
        renderInventory();
      }
      return;
    } else if (btn === 10) {
      // Scroll inventory right
      drawButtonBevel(10, "on");
      setTimeout(() => drawButtonBevel(10, "off"), 120);
      if (state.primero + 7 < state.inventario.length) {
        state.primero++;
        renderInventory();
      }
      return;
    } else if (btn === 11) {
      drawButtonBevel(11, "on");
      setTimeout(() => drawButtonBevel(11, "off"), 120);
      await showSaveLoadModal();
      return;
    } else if (btn === 12) {
      soundEnabled = !soundEnabled;
      drawButtonBevel(12, soundEnabled ? "on" : "off");
      drawStatusBar(soundEnabled ? "SONIDO ACTIVADO" : "SONIDO DESACTIVADO");
      if (soundEnabled) playMML("O4 T160 L16 C E G", true);
      return;
    } else if (btn === 16) {
      drawButtonBevel(16, "on");
      setTimeout(() => drawButtonBevel(16, "off"), 120);
      await showAboutModal();
      return;
    } else if (btn === 17) {
      drawButtonBevel(17, "on");
      setTimeout(() => drawButtonBevel(17, "off"), 120);
      await showExamsModal();
      return;
    } else if (btn === 19) {
      drawButtonBevel(19, "on");
      setTimeout(() => drawButtonBevel(19, "off"), 120);
      if (window.confirm("¿Deseas reiniciar o volver a la introducción?")) {
        runIntroSequence();
      }
      return;
    }

    // Check Scene / Inventory target
    const target = findTargetAt(x, y);
    state.hoveredTarget = target;
    updateTouchRecButton();

    if (target) {
      if (state.selectedVerb > 0) {
        await executeVerbOnTarget(state.selectedVerb, target);
      } else if (
        !target.isInv &&
        (target.name === "SALIDA" ||
          target.name === "PASILLO" ||
          target.name === "AUTOBUS")
      ) {
        // Direct left-click on exit arrows goes straight there!
        await executeVerbOnTarget(1, target);
      } else {
        // Highlight object & show name on tap
        setHighlightedVerb(target.accion);
        drawStatusBar(`${target.name} (Pulsa ⚡ para ${VERB_NAMES[target.accion]})`);
      }
    }
  }

  // Right-click / Recommended Action handler
  async function handleRecommendedAction() {
    ensureAudio();
    if (modalClickResolver) {
      modalClickResolver();
      return;
    }
    if (state.mode === "DIALOG" && dialogueChoiceResolver) {
      dialogueChoiceResolver(-1); // Cancel dialogue
      return;
    }
    if (state.mode === "GAME" && state.hoveredTarget) {
      const t = state.hoveredTarget;
      await executeVerbOnTarget(t.accion, t);
    }
  }

  // =========================================================================
  // EVENT LISTENERS (MOUSE, TOUCH SLIDE/HOLD, KEYBOARD, BUTTONS)
  // =========================================================================
  let isTouching = false;

  canvas.addEventListener("mousemove", (e) => {
    if (isTouching) return;
    const { x, y } = getCanvasCoords(e.clientX, e.clientY);
    handlePointerMove(x, y);
  });

  canvas.addEventListener("mousedown", (e) => {
    if (isTouching) return;
    const { x, y } = getCanvasCoords(e.clientX, e.clientY);
    if (e.button === 2) {
      e.preventDefault();
      handlePointerMove(x, y);
      handleRecommendedAction();
    } else if (e.button === 0) {
      handlePrimaryTap(x, y);
    }
  });

  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  // Touch events: slide finger to inspect & highlight recommended action; tap to interact
  let touchStartPos = null;
  let touchMoved = false;

  canvas.addEventListener(
    "touchstart",
    (e) => {
      isTouching = true;
      if (e.touches.length > 0) {
        const { x, y } = getCanvasCoords(e.touches[0].clientX, e.touches[0].clientY);
        touchStartPos = { x, y };
        touchMoved = false;
        handlePointerMove(x, y);
      }
    },
    { passive: true }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (e.touches.length > 0) {
        const { x, y } = getCanvasCoords(e.touches[0].clientX, e.touches[0].clientY);
        if (
          touchStartPos &&
          (Math.abs(x - touchStartPos.x) > 10 || Math.abs(y - touchStartPos.y) > 10)
        ) {
          touchMoved = true;
        }
        handlePointerMove(x, y);
      }
    },
    { passive: true }
  );

  canvas.addEventListener(
    "touchend",
    (e) => {
      e.preventDefault();
      if (!touchMoved && touchStartPos) {
        handlePrimaryTap(touchStartPos.x, touchStartPos.y);
      }
    },
    { passive: false }
  );

  if (btnRecAction) {
    btnRecAction.addEventListener("click", () => handleRecommendedAction());
  }

  if (btnSkip) {
    btnSkip.addEventListener("click", () => {
      skipRequested = true;
      if (currentSoundAbort) currentSoundAbort.aborted = true;
      if (modalClickResolver) modalClickResolver();
    });
  }

  // Sports touch/mouse controls
  function triggerSportKey(k) {
    if (sportsState.keyWaitResolver) {
      sportsState.keyWaitResolver(k);
    }
  }
  if (btnLeft) {
    btnLeft.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      triggerSportKey("LEFT");
    });
  }
  if (btnRight) {
    btnRight.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      triggerSportKey("RIGHT");
    });
  }
  if (btnSpace) {
    btnSpace.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      triggerSportKey("SPACE");
    });
  }

  // Keyboard shortcuts (for PC/external keyboard: I, C, M, U, A, P, D, H, Arrows, Space)
  window.addEventListener("keydown", (e) => {
    if (state.mode === "SPORTS") {
      if (e.key === "ArrowLeft") triggerSportKey("LEFT");
      else if (e.key === "ArrowRight") triggerSportKey("RIGHT");
      else if (e.key === " ") triggerSportKey("SPACE");
      return;
    }
    if (modalClickResolver) {
      modalClickResolver();
      return;
    }
    if (state.mode === "GAME") {
      const k = e.key.toUpperCase();
      const vIdx = VERB_CODES.indexOf(k);
      if (vIdx > 0) {
        selectVerb(vIdx);
        if (state.hoveredTarget) {
          executeVerbOnTarget(vIdx, state.hoveredTarget);
        }
      }
    }
  });

  // Boot the engine after preloading images
  preloadAllImages().then(() => {
    runIntroSequence();
  });
})();
