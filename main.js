import { GameEngine }   from './engine.js';
import { CharSelectUI } from './charselect.js';

// ============================================================
// COSTANTI
// ============================================================
const CHAR_IMGS = {
  antonio: 'https://vtelpopqybfytrgzkomj.supabase.co/storage/v1/object/public/game-assets/public/09f864e0-2cfa-49b4-b079-0e8e45e85081/af01cb8d-aa9b-4d60-87fb-491d5339206a/5fcba440-7d64-4716-8c85-0b0db57203a1.png',
  sara:    'https://vtelpopqybfytrgzkomj.supabase.co/storage/v1/object/public/game-assets/public/09f864e0-2cfa-49b4-b079-0e8e45e85081/af01cb8d-aa9b-4d60-87fb-491d5339206a/1f489221-9a64-407b-9efa-e894003e3bdd.png',
  simona:  'https://vtelpopqybfytrgzkomj.supabase.co/storage/v1/object/public/game-assets/public/09f864e0-2cfa-49b4-b079-0e8e45e85081/af01cb8d-aa9b-4d60-87fb-491d5339206a/aec4e7c6-ed71-4b08-9eb4-69924668ca09.png',
  danilo:  'https://vtelpopqybfytrgzkomj.supabase.co/storage/v1/object/public/game-assets/public/09f864e0-2cfa-49b4-b079-0e8e45e85081/af01cb8d-aa9b-4d60-87fb-491d5339206a/5a094763-186e-4086-a264-ed42eff875d4.png',
};

const PLAYER_COLORS = ['#00ff88', '#ff6644', '#44aaff', '#ffcc00'];

const PLAYER_KEYS = [
  { up: 'w',         down: 's',         left: 'a',         right: 'd'          },
  { up: 'ArrowUp',   down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  { up: 'i',         down: 'k',         left: 'j',         right: 'l'          },
  { up: '8',         down: '5',         left: '4',         right: '6'          },
];

// ============================================================
// STATE
// ============================================================
let numPlayers    = 1;
let selectedMap   = 'classico';
let playerConfigs = [];
let engine        = null;
let charImages    = {};

// ============================================================
// UTILS
// ============================================================
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id)?.classList.add('active');
}

function preloadImages(urls, onProgress) {
  return new Promise(resolve => {
    const entries = Object.entries(urls);
    const total   = entries.length;
    let loaded    = 0;
    const images  = {};
    if (total === 0) { resolve(images); return; }
    entries.forEach(([key, url]) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = img.onerror = () => {
        images[key] = img;
        loaded++;
        onProgress(loaded / total);
        if (loaded === total) resolve(images);
      };
      img.src = url;
    });
  });
}

function buildDefaultConfigs() {
  const chars = ['antonio', 'sara', 'simona', 'danilo'];
  return Array.from({ length: numPlayers }, (_, i) => ({
    index: i,
    char:  chars[i],
    name:  chars[i].charAt(0).toUpperCase() + chars[i].slice(1),
    color: PLAYER_COLORS[i],
  }));
}

// ============================================================
// GAME FLOW
// ============================================================
function startGame() {
  showScreen('screen-game');
  if (engine) engine.destroy();
  const configs = playerConfigs.length ? playerConfigs : buildDefaultConfigs();
  engine = new GameEngine({
    playerConfigs: configs,
    playerKeys:    PLAYER_KEYS,
    charImages,
    mapId:         selectedMap,
    onEnd:         showEndScreen,
  });
  engine.start();
}

function showEndScreen(results) {
  showScreen('screen-end');
  const sorted  = [...results].sort((a, b) => b.score - a.score);
  const medals  = ['🥇', '🥈', '🥉', '4️⃣'];
  const container = document.getElementById('end-scores');
  container.innerHTML = '';
  sorted.forEach((p, rank) => {
    const div = document.createElement('div');
    div.className = 'end-player';
    div.style.setProperty('--pc', p.color);
    div.innerHTML = `
      <div class="end-rank">${medals[rank]}</div>
      <div class="end-info">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="end-name">${p.name}</span>
          ${rank === 0 ? '<span class="winner-badge">VINCITORE!</span>' : ''}
        </div>
        <div class="end-score-big">${p.score} pt</div>
        <div class="end-detail">📞 ${p.calls} chiamate &nbsp; ☕ ${p.coffees} caffè &nbsp; 😡 ${p.angers} clienti arrabbiati</div>
        <div class="end-msg">${getScoreMessage(p.score, p.angers)}</div>
      </div>
    `;
    container.appendChild(div);
  });
}

function getScoreMessage(score, angers) {
  if (angers >= 5) return '"Hai premuto muto? Perché sembrava di sì."';
  if (score < 0)   return '"Hai premuto muto durante tutta la partita?"';
  if (score < 20)  return '"Re del riaggancio — ogni cliente era un avversario."';
  if (score < 50)  return '"Ci vuole ancora un po\' di pratica, eh."';
  if (score < 80)  return '"Non male! Il cliente aspetta solo 45 minuti."';
  if (score < 120) return '"Ottimo lavoro! Quasi quasi non ti facciamo licenziare."';
  return '"Divinità del call center! Sei leggenda assoluta!"';
}

// ============================================================
// BOOT
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  const bar = document.getElementById('loading-bar');
  const msg = document.getElementById('loading-msg');

  let fakeProgress = 0;
  const fakeInterval = setInterval(() => {
    fakeProgress = Math.min(fakeProgress + 0.05, 0.85);
    bar.style.width = (fakeProgress * 100) + '%';
  }, 80);

  charImages = await preloadImages(CHAR_IMGS, p => {
    bar.style.width = (Math.max(p, fakeProgress) * 100) + '%';
  });

  clearInterval(fakeInterval);
  bar.style.width = '100%';
  msg.textContent = 'Pronti!';
  await new Promise(r => setTimeout(r, 400));

  // ── Selettore numero giocatori ─────────────────────────
  document.querySelectorAll('.count-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.count-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      numPlayers = parseInt(btn.dataset.count);
    });
  });

  // ── Selettore mappa ────────────────────────────────────
  document.querySelectorAll('.map-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.map-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMap = btn.dataset.map;
    });
  });

  // ── Navigazione schermate ──────────────────────────────
  document.getElementById('btn-start').addEventListener('click', () => {
    CharSelectUI.render(numPlayers, CHAR_IMGS, PLAYER_COLORS);
    showScreen('screen-charsel');
  });

  document.getElementById('btn-play').addEventListener('click', () => {
    playerConfigs = CharSelectUI.getConfigs();
    startGame();
  });

  document.getElementById('btn-restart').addEventListener('click', startGame);
  document.getElementById('btn-menu').addEventListener('click', () => {
    playerConfigs = [];
    showScreen('screen-title');
  });

  showScreen('screen-title');
});
