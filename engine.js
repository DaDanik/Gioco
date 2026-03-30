import { buildMap, TILE, TILE_SIZE } from './map.js';
import { ParticleSystem }            from './particles.js';

// ============================================================
// COSTANTI
// ============================================================
const GAME_DURATION    = 120;
const SPEED            = 2.8;
const SPRINT_SPEED     = SPEED * 2.0;
const SPRINT_DURATION  = 3.0;
const PLAYER_SIZE      = 22;
const ITEM_SIZE        = 20;
const MAX_ITEMS        = 14;
const COMBO_THRESHOLD  = 3;
const STUN_DURATION    = 0.5;    // stun breve — la vera penalità è il knockback
const IFRAME_DURATION  = 1.5;   // invulnerabilità post-impatto per scappare
const KNOCKBACK_FORCE  = 5.5;   // impulso iniziale di spinta
const KNOCKBACK_DECAY  = 0.82;  // decadimento per frame (~60fps)
const SHIELD_DURATION  = 4.0;
const MAGNET_DURATION  = 5.0;
const MAGNET_RADIUS    = 120;
const BOMB_RADIUS      = 80;
const ENEMY_PATROL_SPD = 1.4;
const ENEMY_CHASE_SPD  = 2.4;   // uguale al giocatore → raggiungibile solo se stai fermo
const ENEMY_CHASE_DIST = 150;
const ENEMY_WINDUP_DUR = 0.6;   // secondi di "carica" visibile prima di inseguire
const ENEMY_LOSE_DIST  = 220;   // distanza a cui il nemico rinuncia
const MAX_ENEMIES      = 3;
const ENEMY_SPAWN_INT  = 18;

const ITEM_TYPES = [
  { type: 'call',   emoji: '📞', color: '#00ff88', points: +10, glow: '#00ff88' },
  { type: 'coffee', emoji: '☕', color: '#44aaff', points:  +5, glow: '#44aaff' },
  { type: 'angry',  emoji: '😡', color: '#ff4444', points:  -8, glow: '#ff4444' },
  { type: 'sprint', emoji: '⚡', color: '#ffff00', points:   0, glow: '#ffff00' },
  { type: 'shield', emoji: '🛡️', color: '#00cfff', points:   0, glow: '#00cfff' },
  { type: 'magnet', emoji: '🧲', color: '#ff88ff', points:   0, glow: '#ff88ff' },
  { type: 'bomb',   emoji: '💣', color: '#ff6600', points:   0, glow: '#ff6600' },
];

// ============================================================
// GAME ENGINE
// ============================================================
export class GameEngine {
  constructor({ playerConfigs, playerKeys, charImages, mapId, onEnd }) {
    this.playerConfigs = playerConfigs;
    this.playerKeys    = playerKeys;
    this.charImages    = charImages ?? {};
    this.mapId         = mapId ?? 'classico';
    this.onEnd         = onEnd;

    this.canvas  = document.getElementById('game-canvas');
    this.ctx     = this.canvas.getContext('2d');
    this.flashEl = document.getElementById('flash-overlay');

    this.running      = false;
    this.raf          = null;
    this.lastTime     = 0;
    this.timeLeft     = GAME_DURATION;
    this.particles    = new ParticleSystem();
    this.flashTimeout = null;
    this.keys         = {};
    this.players      = [];
    this.items        = [];
    this.enemies      = [];
    this.spawnTimer   = 0;
    this.enemyTimer   = ENEMY_SPAWN_INT * 0.5;
    this.angerRecent  = 0;
  }

  // ----------------------------------------------------------
  // LIFECYCLE
  // ----------------------------------------------------------
  start() {
    this._resize();
    this._buildPlayers();
    this._buildHUD();
    this._bindKeys();
    this._bindMobile();
    this._resizeFn = () => this._resize();
    window.addEventListener('resize', this._resizeFn);
    this.running  = true;
    this.lastTime = performance.now();
    this._spawnItems(7);
    this.raf = requestAnimationFrame(ts => this._loop(ts));
  }

  destroy() {
    this.running = false;
    if (this.raf)       cancelAnimationFrame(this.raf);
    if (this._resizeFn) window.removeEventListener('resize', this._resizeFn);
    if (this._keydown)  document.removeEventListener('keydown', this._keydown);
    if (this._keyup)    document.removeEventListener('keyup',   this._keyup);
  }

  // ----------------------------------------------------------
  // PLAYERS
  // ----------------------------------------------------------
  _buildPlayers() {
    const spawns = this.mapData.spawns;
    this.players = this.playerConfigs.map((cfg, i) => {
      const sp = spawns[i] ?? spawns[0];
      return {
        ...cfg,
        x: sp.col * TILE_SIZE + TILE_SIZE / 2,
        y: sp.row * TILE_SIZE + TILE_SIZE / 2,
        score: 0, calls: 0, coffees: 0, angers: 0,
        vx: 0, vy: 0, wobble: 0,
        stunTimer:   0,
        sprintTimer: 0,
        shieldTimer: 0,
        magnetTimer: 0,
        comboCount:  0,
        iFrameTimer: 0,   // invulnerabilità post-impatto
        kbVx: 0,          // knockback velocity X
        kbVy: 0,          // knockback velocity Y
      };
    });
  }

  // ----------------------------------------------------------
  // NEMICI AI  —  patrol ➜ windup ➜ chase ➜ patrol
  // ----------------------------------------------------------
  _spawnEnemy() {
    if (this.enemies.length >= MAX_ENEMIES) return;
    const pos = this._randomFloorPos(true);
    if (!pos) return;
    this.enemies.push({
      x: pos.x, y: pos.y,
      vx: 0, vy: 0,
      state: 'patrol',        // 'patrol' | 'windup' | 'chase'
      target: null,
      patrolAngle: Math.random() * Math.PI * 2,
      patrolTimer: 0,
      windupTimer: 0,
      stunTimer: 0,
      wobble: 0,
      phase: Math.random() * Math.PI * 2,
    });
  }

  _updateEnemies(dt) {
    this.enemyTimer -= dt;
    if (this.enemyTimer <= 0) { this._spawnEnemy(); this.enemyTimer = ENEMY_SPAWN_INT; }

    const map  = this.mapData;
    const half = PLAYER_SIZE / 2;

    this.enemies.forEach(e => {
      if (e.stunTimer > 0) { e.stunTimer -= dt; e.vx = 0; e.vy = 0; return; }

      e.wobble += dt * 6;

      // Trova il giocatore più vicino che non ha scudo né iframe
      let nearest = null, minDist = Infinity;
      this.players.forEach(p => {
        if (p.shieldTimer > 0 || p.iFrameTimer > 0) return;
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (d < minDist) { minDist = d; nearest = p; }
      });

      // ── Macchina a stati ────────────────────────────────────
      if (e.state === 'patrol') {
        if (nearest && minDist < ENEMY_CHASE_DIST) {
          // Entra in windup: si ferma e telegraphs l'attacco
          e.state       = 'windup';
          e.target      = nearest;
          e.windupTimer = ENEMY_WINDUP_DUR;
          e.vx = 0; e.vy = 0;
        } else {
          e.patrolTimer -= dt;
          if (e.patrolTimer <= 0) {
            e.patrolAngle += (Math.random() - 0.5) * Math.PI;
            e.patrolTimer  = 0.8 + Math.random() * 1.2;
          }
          e.vx = Math.cos(e.patrolAngle) * ENEMY_PATROL_SPD;
          e.vy = Math.sin(e.patrolAngle) * ENEMY_PATROL_SPD;
        }

      } else if (e.state === 'windup') {
        e.windupTimer -= dt;
        e.vx = 0; e.vy = 0;
        // Se il bersaglio è fuggito (scudo o iframe) torna a patrol
        if (!nearest || minDist > ENEMY_LOSE_DIST) {
          e.state = 'patrol'; e.target = null;
        } else if (e.windupTimer <= 0) {
          e.state = 'chase'; e.target = nearest;
        }

      } else if (e.state === 'chase') {
        // Aggiorna bersaglio se quello attuale è protetto
        if (!e.target || e.target.shieldTimer > 0 || e.target.iFrameTimer > 0) {
          e.target = nearest;
        }
        if (!e.target || minDist > ENEMY_LOSE_DIST) {
          e.state = 'patrol'; e.target = null;
        } else {
          const d = Math.hypot(e.target.x - e.x, e.target.y - e.y);
          if (d > 1) {
            e.vx = (e.target.x - e.x) / d * ENEMY_CHASE_SPD;
            e.vy = (e.target.y - e.y) / d * ENEMY_CHASE_SPD;
          }
        }
      }

      // ── Movimento con wall sliding ───────────────────────────
      const nx = e.x + e.vx, ny = e.y + e.vy;
      if (!this._wallCheck(nx, e.y, half, map)) e.x = nx;
      else { e.vx = 0; e.patrolAngle += Math.PI * 0.75; }
      if (!this._wallCheck(e.x, ny, half, map)) e.y = ny;
      else { e.vy = 0; e.patrolAngle += Math.PI * 0.75; }
      e.x = Math.max(half, Math.min(this.mapPixW - half, e.x));
      e.y = Math.max(half, Math.min(this.mapPixH - half, e.y));

      // ── Collisione con giocatori ─────────────────────────────
      this.players.forEach(p => {
        const d = Math.hypot(p.x - e.x, p.y - e.y);

        if (p.shieldTimer > 0) {
          if (d < PLAYER_SIZE * 1.3) {
            const nx2 = (e.x - p.x) / (d || 1), ny2 = (e.y - p.y) / (d || 1);
            e.x += nx2 * 22; e.y += ny2 * 22;
            e.stunTimer = 0.6; e.state = 'patrol'; e.target = null;
          }
          return;
        }
        if (p.iFrameTimer > 0) return;

        if (d < PLAYER_SIZE * 1.1) {
          // Knockback — spinge il giocatore via dal nemico
          const ndx = d > 0 ? (p.x - e.x) / d : 1;
          const ndy = d > 0 ? (p.y - e.y) / d : 0;
          p.kbVx = ndx * KNOCKBACK_FORCE;
          p.kbVy = ndy * KNOCKBACK_FORCE;

          p.stunTimer   = STUN_DURATION;
          p.iFrameTimer = IFRAME_DURATION;
          p.score      -= 5;
          p.comboCount  = 0;

          e.stunTimer = 0.7; e.state = 'patrol'; e.target = null;

          this.particles.addText({ x: p.x, y: p.y - 28, text: '−5 💢',  color: '#ff4444', life: 1.0 });
          this.particles.addText({ x: p.x, y: p.y - 44, text: 'SCAPPA!', color: '#ffcc00', life: 1.2 });
          this._flash('red');
        }
      });
    });
  }

  // ----------------------------------------------------------
  // RESIZE
  // ----------------------------------------------------------
  _resize() {
    const root = document.getElementById('screen-game');
    const w    = root.clientWidth  || window.innerWidth;
    const h    = root.clientHeight || window.innerHeight;
    this.canvas.width  = w;
    this.canvas.height = h;
    const hudH = document.getElementById('hud').offsetHeight || 54;
    this.viewW = w; this.viewH = h - hudH; this.hudH = hudH;
    this.canvas.style.top    = hudH + 'px';
    this.canvas.style.height = (h - hudH) + 'px';
    this.mapData = buildMap(this.mapId);
    this.mapPixW = this.mapData.cols * TILE_SIZE;
    this.mapPixH = this.mapData.rows * TILE_SIZE;
  }

  // ----------------------------------------------------------
  // HUD
  // ----------------------------------------------------------
  _buildHUD() {
    const hud = document.getElementById('hud');
    hud.innerHTML = '';
    this.players.forEach(p => {
      const el = document.createElement('div');
      el.className = 'hud-player';
      el.style.setProperty('--pc', p.color);
      el.id = `hud-p${p.index}`;
      el.innerHTML = `
        <div class="hud-name">P${p.index + 1} ${p.name}</div>
        <div class="hud-score" id="hud-score-${p.index}">0</div>
        <div class="hud-stats" id="hud-stats-${p.index}">📞0 ☕0 😡0</div>
      `;
      hud.appendChild(el);
    });
    const timerEl = document.createElement('div');
    timerEl.className   = 'hud-timer';
    timerEl.id          = 'hud-timer';
    timerEl.textContent = '2:00';
    hud.insertBefore(timerEl, hud.children[Math.floor(hud.children.length / 2)] ?? null);
  }

  _updateHUD() {
    this.players.forEach(p => {
      const scoreEl = document.getElementById(`hud-score-${p.index}`);
      const statsEl = document.getElementById(`hud-stats-${p.index}`);
      if (scoreEl) scoreEl.textContent = p.score;
      if (statsEl) {
        let ex = '';
        if (p.comboCount  >= COMBO_THRESHOLD) ex += ` 🔥×${p.comboCount}`;
        if (p.sprintTimer >  0)               ex += ' ⚡';
        if (p.shieldTimer >  0)               ex += ' 🛡️';
        if (p.magnetTimer >  0)               ex += ' 🧲';
        if (p.iFrameTimer >  0)               ex += ' 👻';
        if (p.stunTimer   >  0)               ex += ' 💫';
        statsEl.textContent = `📞${p.calls} ☕${p.coffees} 😡${p.angers}${ex}`;
      }
    });
    const secs    = Math.max(0, Math.ceil(this.timeLeft));
    const timerEl = document.getElementById('hud-timer');
    if (timerEl) {
      timerEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      timerEl.className   = 'hud-timer' + (secs <= 10 ? ' urgent' : '');
    }
  }

  // ----------------------------------------------------------
  // INPUT
  // ----------------------------------------------------------
  _bindKeys() {
    this._keydown = e => { this.keys[e.key] = true; };
    this._keyup   = e => { this.keys[e.key] = false; };
    document.addEventListener('keydown', this._keydown);
    document.addEventListener('keyup',   this._keyup);
  }

  _bindMobile() {
    const dpad = document.getElementById('dpad-p1');
    if (!dpad) return;
    dpad.style.setProperty('--pc', this.players[0]?.color ?? '#fff');
    const keyMap = { up: 'w', down: 's', left: 'a', right: 'd' };
    dpad.querySelectorAll('.dpad-btn[data-dir]').forEach(btn => {
      const key = keyMap[btn.dataset.dir];
      btn.addEventListener('touchstart',  e => { e.preventDefault(); this.keys[key] = true;  btn.classList.add('pressed');    }, { passive: false });
      btn.addEventListener('touchend',    e => { e.preventDefault(); this.keys[key] = false; btn.classList.remove('pressed'); }, { passive: false });
      btn.addEventListener('touchcancel', () => { this.keys[key] = false; btn.classList.remove('pressed'); });
    });
  }

  // ----------------------------------------------------------
  // MAIN LOOP
  // ----------------------------------------------------------
  _loop(ts) {
    if (!this.running) return;
    const dt = Math.min((ts - this.lastTime) / 1000, 0.05);
    this.lastTime = ts;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0; this._updateHUD(); this._end(); return;
    }
    this._update(dt);
    this._draw();
    this._updateHUD();
    this.raf = requestAnimationFrame(ts2 => this._loop(ts2));
  }

  // ----------------------------------------------------------
  // UPDATE
  // ----------------------------------------------------------
  _update(dt) {
    this.players.forEach((p, i) => {
      if (p.stunTimer   > 0) p.stunTimer   -= dt;
      if (p.sprintTimer > 0) p.sprintTimer -= dt;
      if (p.shieldTimer > 0) p.shieldTimer -= dt;
      if (p.magnetTimer > 0) p.magnetTimer -= dt;
      if (p.iFrameTimer > 0) p.iFrameTimer -= dt;

      // Knockback (agisce anche durante stun)
      if (Math.abs(p.kbVx) > 0.05 || Math.abs(p.kbVy) > 0.05) {
        const half = PLAYER_SIZE / 2;
        const kbnx = p.x + p.kbVx, kbny = p.y + p.kbVy;
        if (!this._wallCheck(kbnx, p.y, half, this.mapData)) p.x = kbnx; else p.kbVx = 0;
        if (!this._wallCheck(p.x, kbny, half, this.mapData)) p.y = kbny; else p.kbVy = 0;
        p.kbVx *= KNOCKBACK_DECAY;
        p.kbVy *= KNOCKBACK_DECAY;
      } else { p.kbVx = 0; p.kbVy = 0; }

      if (p.stunTimer > 0) { p.vx = 0; p.vy = 0; return; }

      const keys = this.playerKeys[i];
      let dx = 0, dy = 0;
      if (this.keys[keys.up])    dy -= 1;
      if (this.keys[keys.down])  dy += 1;
      if (this.keys[keys.left])  dx -= 1;
      if (this.keys[keys.right]) dx += 1;
      const len = Math.hypot(dx, dy);
      if (len > 0) { dx /= len; dy /= len; }

      const speed = p.sprintTimer > 0 ? SPRINT_SPEED : SPEED;
      p.vx = dx * speed; p.vy = dy * speed;
      p.wobble += dt * 8 * len;
      this._movePlayer(p);
    });

    // Magnete
    this.players.forEach(p => {
      if (p.magnetTimer <= 0) return;
      this.items.forEach(item => {
        if (item.type !== 'call' && item.type !== 'coffee') return;
        const d = Math.hypot(p.x - item.x, p.y - item.y);
        if (d < MAGNET_RADIUS && d > 2) {
          const spd = 180 * (1 - d / MAGNET_RADIUS);
          item.x += (p.x - item.x) / d * spd * 0.016;
          item.y += (p.y - item.y) / d * spd * 0.016;
        }
      });
    });

    this._resolvePlayerCollisions();
    this._updateEnemies(dt);

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.items.length < MAX_ITEMS) {
      this._spawnItems(1);
      this.spawnTimer = 1.2 + Math.random() * 0.8;
    }
    this.angerRecent = Math.max(0, this.angerRecent - dt * 0.5);

    const t = performance.now() / 1000;
    this.items.forEach(item => {
      item.wave = Math.sin(t * 2.5 + item.phase) * 4;
      item.glow = 0.5 + 0.5 * Math.sin(t * 3 + item.phase);
    });

    this.players.forEach(p => {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        if (Math.hypot(p.x - item.x, p.y - item.y) < PLAYER_SIZE * 0.7 + ITEM_SIZE * 0.6) {
          this._collect(p, item, i);
        }
      }
    });

    this.particles.update(dt);
  }

  _resolvePlayerCollisions() {
    const minDist = PLAYER_SIZE * 1.2, half = PLAYER_SIZE / 2;
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i], b = this.players[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < minDist && dist > 0.01) {
          const ov = (minDist - dist) / 2, nx = dx / dist, ny = dy / dist;
          a.x += nx * ov; a.y += ny * ov;
          b.x -= nx * ov; b.y -= ny * ov;
          for (const p of [a, b]) {
            p.x = Math.max(half, Math.min(this.mapPixW - half, p.x));
            p.y = Math.max(half, Math.min(this.mapPixH - half, p.y));
          }
        }
      }
    }
  }

  _movePlayer(p) {
    const map = this.mapData, half = PLAYER_SIZE / 2;
    const nx = p.x + p.vx, ny = p.y + p.vy;
    if (!this._wallCheck(nx, p.y, half, map)) p.x = nx; else p.vx = 0;
    if (!this._wallCheck(p.x, ny, half, map)) p.y = ny; else p.vy = 0;
    p.x = Math.max(half, Math.min(this.mapPixW - half, p.x));
    p.y = Math.max(half, Math.min(this.mapPixH - half, p.y));
  }

  _wallCheck(x, y, half, map) {
    const corners = [
      [x - half + 2, y - half + 2], [x + half - 2, y - half + 2],
      [x - half + 2, y + half - 2], [x + half - 2, y + half - 2],
    ];
    for (const [cx, cy] of corners) {
      const col = Math.floor(cx / TILE_SIZE), row = Math.floor(cy / TILE_SIZE);
      if (row < 0 || row >= map.rows || col < 0 || col >= map.cols) return true;
      const t = map.tiles[row][col];
      if (t === TILE.WALL || t === TILE.DESK) return true;
    }
    return false;
  }

  // ----------------------------------------------------------
  // RACCOLTA ITEM
  // ----------------------------------------------------------
  _collect(player, item, idx) {
    this.items.splice(idx, 1);
    const def = ITEM_TYPES.find(t => t.type === item.type);
    let points = def.points;

    switch (item.type) {
      case 'call':
        player.calls++;
        player.comboCount++;
        if (player.comboCount >= COMBO_THRESHOLD) {
          points *= 2;
          this.particles.addText({ x: item.x, y: item.y - 32, text: `🔥 COMBO ×${player.comboCount}!`, color: '#ff8800', life: 1.4 });
        }
        break;
      case 'coffee': player.coffees++; break;
      case 'angry':
        if (player.shieldTimer > 0) {
          this.particles.addText({ x: item.x, y: item.y - 24, text: '🛡️ BLOCCATO!', color: '#00cfff', life: 1.0 });
          this._flash('blue'); return;
        }
        player.angers++; player.comboCount = 0;
        player.stunTimer = STUN_DURATION; this.angerRecent += 2;
        break;
      case 'sprint':
        player.sprintTimer = SPRINT_DURATION;
        this.particles.addText({ x: item.x, y: item.y - 24, text: '⚡ SPRINT!', color: '#ffff00', life: 1.0 });
        break;
      case 'shield':
        player.shieldTimer = SHIELD_DURATION;
        this.particles.addText({ x: item.x, y: item.y - 24, text: '🛡️ SCUDO!', color: '#00cfff', life: 1.0 });
        break;
      case 'magnet':
        player.magnetTimer = MAGNET_DURATION;
        this.particles.addText({ x: item.x, y: item.y - 24, text: '🧲 MAGNETE!', color: '#ff88ff', life: 1.0 });
        break;
      case 'bomb': this._explodeBomb(player, item.x, item.y); break;
    }

    player.score += points;

    const count = ['sprint','shield','magnet','bomb'].includes(item.type) ? 30 : 18;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2, spd = 60 + Math.random() * 100;
      this.particles.add({ x: item.x, y: item.y, vx: Math.cos(angle)*spd, vy: Math.sin(angle)*spd, color: def.color, life: 0.5 + Math.random()*0.5, size: 3 + Math.random()*5, alpha: 1 });
    }
    this._flash({ angry:'red', coffee:'blue', sprint:'yellow', call:'green', shield:'blue', magnet:'yellow', bomb:'red' }[item.type]);
    if (points !== 0) {
      this.particles.addText({ x: item.x, y: item.y - 10, text: (points > 0 ? '+' : '') + points, color: points > 0 ? '#ffff00' : '#ff4444', life: 1.0 });
    }
  }

  _explodeBomb(player, bx, by) {
    this.particles.addText({ x: bx, y: by - 36, text: '💥 BOOM!', color: '#ff6600', life: 1.4 });
    this.enemies.forEach(e => {
      if (Math.hypot(e.x - bx, e.y - by) < BOMB_RADIUS) {
        e.stunTimer = 2.5; e.state = 'patrol'; e.target = null;
        for (let i = 0; i < 20; i++) {
          const a = Math.random() * Math.PI * 2;
          this.particles.add({ x: e.x, y: e.y, vx: Math.cos(a)*80, vy: Math.sin(a)*80, color:'#ff6600', life:0.6, size:4, alpha:1 });
        }
      }
    });
    this.players.forEach(p => {
      if (p === player || p.shieldTimer > 0 || p.iFrameTimer > 0) return;
      if (Math.hypot(p.x - bx, p.y - by) < BOMB_RADIUS) {
        const ndx = (p.x - bx) || 1, ndy = (p.y - by) || 0, nd = Math.hypot(ndx, ndy) || 1;
        p.kbVx = (ndx / nd) * KNOCKBACK_FORCE * 1.5;
        p.kbVy = (ndy / nd) * KNOCKBACK_FORCE * 1.5;
        p.stunTimer = STUN_DURATION; p.iFrameTimer = IFRAME_DURATION;
        this.particles.addText({ x: p.x, y: p.y - 28, text: '💥 STUN!', color: '#ff6600', life: 1.0 });
      }
    });
    for (let i = 0; i < 50; i++) {
      const a = (i/50)*Math.PI*2, r = 40 + Math.random()*BOMB_RADIUS;
      this.particles.add({ x: bx, y: by, vx: Math.cos(a)*r*2, vy: Math.sin(a)*r*2, color: i%3===0?'#ff6600':i%3===1?'#ffcc00':'#ff4444', life:0.4+Math.random()*0.4, size:4+Math.random()*6, alpha:1 });
    }
    this._flash('red');
  }

  _flash(type) {
    const el = this.flashEl; if (!el) return;
    clearTimeout(this.flashTimeout);
    el.className = `flash-${type}`; el.style.opacity = '1';
    this.flashTimeout = setTimeout(() => { el.style.opacity = '0'; el.className = ''; }, 200);
  }

  // ----------------------------------------------------------
  // SPAWN ITEM
  // ----------------------------------------------------------
  _spawnItems(count) {
    for (let n = 0; n < count; n++) {
      const r = Math.random();
      const hasSprint = this.items.some(i => i.type === 'sprint');
      const hasShield = this.items.some(i => i.type === 'shield');
      const hasMagnet = this.items.some(i => i.type === 'magnet');
      const hasBomb   = this.items.some(i => i.type === 'bomb');
      let type;

      if      (!hasSprint && r < 0.05) type = 'sprint';
      else if (!hasShield && r < 0.09) type = 'shield';
      else if (!hasMagnet && r < 0.12) type = 'magnet';
      else if (!hasBomb   && r < 0.15) type = 'bomb';
      else {
        const r2 = Math.random(), totalAngers = this.players.reduce((s,p)=>s+p.angers,0);
        type = (totalAngers >= 3 || this.angerRecent > 4)
          ? (r2 < 0.55 ? 'call' : r2 < 0.90 ? 'coffee' : 'angry')
          : (r2 < 0.40 ? 'call' : r2 < 0.73 ? 'coffee' : 'angry');
      }
      const pos = this._randomFloorPos();
      if (!pos) continue;
      this.items.push({ x: pos.x, y: pos.y, type, phase: Math.random()*Math.PI*2, wave: 0, glow: 0.5 });
    }
  }

  _randomFloorPos(farFromPlayers = false) {
    const map = this.mapData;
    for (let attempt = 0; attempt < 60; attempt++) {
      const col = 1 + Math.floor(Math.random() * (map.cols - 2));
      const row = 1 + Math.floor(Math.random() * (map.rows - 2));
      if (map.tiles[row][col] !== TILE.FLOOR) continue;
      const x = col * TILE_SIZE + TILE_SIZE / 2;
      const y = row * TILE_SIZE + TILE_SIZE / 2;
      if (farFromPlayers && this.players.some(p => Math.hypot(p.x-x,p.y-y) < 120)) continue;
      return { x, y };
    }
    return null;
  }

  // ----------------------------------------------------------
  // DRAW
  // ----------------------------------------------------------
  _draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.viewW, this.viewH);

    let camX, camY;
    if (this.players.length === 1) {
      camX = this.players[0].x - this.viewW / 2;
      camY = this.players[0].y - this.viewH / 2;
    } else {
      const avgX = this.players.reduce((s,p)=>s+p.x,0) / this.players.length;
      const avgY = this.players.reduce((s,p)=>s+p.y,0) / this.players.length;
      camX = avgX - this.viewW / 2; camY = avgY - this.viewH / 2;
    }
    camX = Math.max(0, Math.min(this.mapPixW - this.viewW, camX));
    camY = Math.max(0, Math.min(this.mapPixH - this.viewH, camY));
    this.camX = camX; this.camY = camY;

    ctx.save();
    ctx.translate(-camX, -camY);
    this._drawMap(ctx);
    this._drawItems(ctx);
    this.particles.draw(ctx);
    this._drawEnemies(ctx);
    this._drawPlayers(ctx);
    ctx.restore();
  }

  _drawMap(ctx) {
    const map = this.mapData;
    const startCol = Math.max(0, Math.floor(this.camX / TILE_SIZE) - 1);
    const endCol   = Math.min(map.cols-1, Math.ceil((this.camX+this.viewW)/TILE_SIZE)+1);
    const startRow = Math.max(0, Math.floor(this.camY / TILE_SIZE) - 1);
    const endRow   = Math.min(map.rows-1, Math.ceil((this.camY+this.viewH)/TILE_SIZE)+1);
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const tile = map.tiles[r][c], x = c*TILE_SIZE, y = r*TILE_SIZE;
        if (tile === TILE.WALL) {
          ctx.fillStyle='#1a1a3a'; ctx.fillRect(x,y,TILE_SIZE,TILE_SIZE);
          ctx.fillStyle='#2a2a5a'; ctx.fillRect(x+1,y+1,TILE_SIZE-2,TILE_SIZE-2);
          ctx.strokeStyle='#3a3a7a'; ctx.lineWidth=1; ctx.strokeRect(x+1,y+1,TILE_SIZE-2,TILE_SIZE-2);
        } else if (tile === TILE.DESK) {
          ctx.fillStyle='#2a1a0a'; ctx.fillRect(x,y,TILE_SIZE,TILE_SIZE);
          ctx.fillStyle='#5a3a1a'; ctx.fillRect(x+2,y+2,TILE_SIZE-4,TILE_SIZE-4);
          ctx.fillStyle='#7a5a2a'; ctx.fillRect(x+4,y+4,TILE_SIZE-8,4);
          ctx.fillStyle='#336699'; ctx.fillRect(x+6,y+10,10,7);
          ctx.fillStyle='#55aaff'; ctx.fillRect(x+7,y+11,8,5);
        } else {
          ctx.fillStyle = r%2===c%2 ? '#13131f' : '#111119';
          ctx.fillRect(x,y,TILE_SIZE,TILE_SIZE);
        }
      }
    }
  }

  _drawItems(ctx) {
    this.items.forEach(item => {
      const def = ITEM_TYPES.find(d=>d.type===item.type), iy = item.y + item.wave;
      const grad = ctx.createRadialGradient(item.x,iy,0,item.x,iy,ITEM_SIZE*1.5);
      grad.addColorStop(0, def.glow+'aa'); grad.addColorStop(1,'transparent');
      ctx.beginPath(); ctx.arc(item.x,iy,ITEM_SIZE*1.5,0,Math.PI*2); ctx.fillStyle=grad; ctx.fill();
      ctx.save(); ctx.globalAlpha=0.85+item.glow*0.15;
      ctx.font=`${ITEM_SIZE}px serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(def.emoji,item.x,iy); ctx.restore();
    });
  }

  _drawEnemies(ctx) {
    const t = performance.now() / 1000;
    this.enemies.forEach(e => {
      const ey = e.y + Math.sin(e.wobble)*2, half = PLAYER_SIZE/2;
      const isWindup = e.state==='windup', isChase = e.state==='chase';

      // Ombra
      ctx.beginPath(); ctx.ellipse(e.x,e.y+half-2,half*0.7,4,0,0,Math.PI*2);
      ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fill();

      // ── Aura arancione WINDUP (si espande con la carica) ───
      if (isWindup) {
        const prog  = 1 - e.windupTimer / ENEMY_WINDUP_DUR;
        const pulse = 0.5 + 0.5*Math.sin(t*18);
        const r     = half + 8 + prog*16;
        const aGrad = ctx.createRadialGradient(e.x,e.y,half*0.3,e.x,e.y,r);
        aGrad.addColorStop(0,`rgba(255,140,0,${0.5+pulse*0.4})`);
        aGrad.addColorStop(1,'rgba(255,80,0,0)');
        ctx.beginPath(); ctx.arc(e.x,e.y,r,0,Math.PI*2); ctx.fillStyle=aGrad; ctx.fill();
        // Cerchio di carica
        ctx.beginPath(); ctx.arc(e.x,e.y,half+3+prog*14,0,Math.PI*2);
        ctx.strokeStyle=`rgba(255,160,0,${0.8+pulse*0.2})`; ctx.lineWidth=3; ctx.stroke();
        // ⚠️ sopra il bersaglio
        if (e.target) {
          ctx.save(); ctx.globalAlpha=0.7+pulse*0.3;
          ctx.font='18px serif'; ctx.textAlign='center'; ctx.textBaseline='bottom';
          ctx.fillText('⚠️', e.target.x, e.target.y-PLAYER_SIZE-4);
          ctx.restore();
        }
      }

      // ── Aura rossa CHASE ───────────────────────────────────
      if (isChase) {
        const pulse = 0.5+0.5*Math.sin(t*10);
        const aGrad = ctx.createRadialGradient(e.x,e.y,half,e.x,e.y,half+16+pulse*8);
        aGrad.addColorStop(0,`rgba(255,50,0,${0.3+pulse*0.3})`);
        aGrad.addColorStop(1,'rgba(255,50,0,0)');
        ctx.beginPath(); ctx.arc(e.x,e.y,half+16+pulse*8,0,Math.PI*2); ctx.fillStyle=aGrad; ctx.fill();
      }

      // Ring
      ctx.beginPath(); ctx.arc(e.x,ey,half+4,0,Math.PI*2);
      ctx.strokeStyle = isChase?'#ff2200cc':isWindup?'#ff8800cc':'#aa220055';
      ctx.lineWidth=(isChase||isWindup)?4:2; ctx.stroke();

      // Sprite (flicker se stunnato)
      ctx.save();
      if (e.stunTimer>0) ctx.globalAlpha=0.4+0.6*Math.abs(Math.sin(t*20));
      ctx.font=`${PLAYER_SIZE}px serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(isWindup?'😠':isChase?'😡':'😤', e.x, ey);
      ctx.restore();

      // Label
      ctx.font='bold 8px monospace'; ctx.textAlign='center'; ctx.textBaseline='bottom';
      ctx.fillStyle=isChase?'#ff4444':isWindup?'#ffaa00':'#aa4422';
      ctx.fillText(isChase?'ARRABBIATO!':isWindup?'ATTENZIONE!':'cliente...', e.x, e.y-half-2);
    });
  }

  _drawPlayers(ctx) {
    const t = performance.now() / 1000;
    this.players.forEach(p => {
      const img = this.charImages[p.char], py = p.y+Math.sin(p.wobble)*2, half = PLAYER_SIZE/2;

      // Scudo
      if (p.shieldTimer > 0) {
        const pulse = 0.5+0.5*Math.sin(t*8);
        const sGrad = ctx.createRadialGradient(p.x,p.y,half,p.x,p.y,half+18+pulse*6);
        sGrad.addColorStop(0,`rgba(0,200,255,${0.35+pulse*0.25})`); sGrad.addColorStop(1,'rgba(0,200,255,0)');
        ctx.beginPath(); ctx.arc(p.x,p.y,half+18+pulse*6,0,Math.PI*2); ctx.fillStyle=sGrad; ctx.fill();
        ctx.beginPath(); ctx.arc(p.x,p.y,half+10,0,Math.PI*2);
        ctx.strokeStyle=`rgba(0,210,255,${0.6+pulse*0.4})`; ctx.lineWidth=3; ctx.stroke();
      }

      // ── Aura invincibilità iframe (bianco pulsante) ────────
      if (p.iFrameTimer > 0) {
        const pulse = 0.5+0.5*Math.sin(t*22);
        ctx.beginPath(); ctx.arc(p.x,p.y,half+7,0,Math.PI*2);
        ctx.strokeStyle=`rgba(255,255,255,${0.25+pulse*0.55})`;
        ctx.lineWidth=3; ctx.stroke();
      }

      // Magnete
      if (p.magnetTimer > 0) {
        for (let s=0;s<6;s++) {
          const a=(s/6)*Math.PI*2+t*3, r=half+14+Math.sin(t*5+s)*4;
          ctx.beginPath(); ctx.arc(p.x+Math.cos(a)*r,p.y+Math.sin(a)*r,3,0,Math.PI*2);
          ctx.fillStyle='#ff88ff'; ctx.fill();
        }
      }

      // Sprint
      if (p.sprintTimer > 0) {
        const pulse=0.5+0.5*Math.sin(t*14);
        const aGrad=ctx.createRadialGradient(p.x,p.y,half,p.x,p.y,half+10+pulse*6);
        aGrad.addColorStop(0,`rgba(255,230,0,${0.35+pulse*0.35})`); aGrad.addColorStop(1,'rgba(255,230,0,0)');
        ctx.beginPath(); ctx.arc(p.x,p.y,half+10+pulse*6,0,Math.PI*2); ctx.fillStyle=aGrad; ctx.fill();
        for (let s=0;s<4;s++) {
          const a=(s/4)*Math.PI*2+t*5;
          ctx.beginPath(); ctx.arc(p.x+Math.cos(a)*(half+8),p.y+Math.sin(a)*(half+8),2,0,Math.PI*2);
          ctx.fillStyle='rgba(255,255,100,0.8)'; ctx.fill();
        }
      }

      // Ombra
      ctx.beginPath(); ctx.ellipse(p.x,p.y+half-2,half*0.7,4,0,0,Math.PI*2);
      ctx.fillStyle='rgba(0,0,0,0.4)'; ctx.fill();

      // Ring
      const isCombo=p.comboCount>=COMBO_THRESHOLD, ringColor=isCombo?'#ff8800':p.color;
      ctx.beginPath(); ctx.arc(p.x,py,half+4,0,Math.PI*2);
      ctx.strokeStyle=ringColor+(isCombo?'cc':'88'); ctx.lineWidth=isCombo?4:3; ctx.stroke();

      // Stun ring
      if (p.stunTimer>0) {
        ctx.beginPath(); ctx.arc(p.x,py,half+8,0,Math.PI*2);
        ctx.strokeStyle=`rgba(255,50,50,${Math.min(Math.abs(Math.sin(t*18))*p.stunTimer*1.5,0.9)})`;
        ctx.lineWidth=4; ctx.stroke();
      }

      // Sprite
      ctx.save();
      if (p.stunTimer   > 0) ctx.globalAlpha = 0.45+0.55*Math.abs(Math.sin(t*22));
      else if (p.iFrameTimer > 0) ctx.globalAlpha = 0.55+0.45*Math.abs(Math.sin(t*18));
      if (img && img.complete && img.naturalWidth>0) {
        ctx.drawImage(img,p.x-half,py-half,PLAYER_SIZE,PLAYER_SIZE);
      } else {
        ctx.beginPath(); ctx.arc(p.x,py,half,0,Math.PI*2); ctx.fillStyle=p.color; ctx.fill();
        ctx.fillStyle='#fff'; ctx.font='bold 12px monospace';
        ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText(p.name[0],p.x,py);
      }
      ctx.restore();

      // Nome
      ctx.font='bold 9px monospace'; ctx.textAlign='center'; ctx.textBaseline='bottom';
      ctx.fillStyle=ringColor; ctx.fillText(p.name,p.x,p.y-half-2);
    });
  }

  // ----------------------------------------------------------
  // FINE PARTITA
  // ----------------------------------------------------------
  _end() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    const results = this.players.map(p => ({
      name: p.name, color: p.color,
      score: p.score, calls: p.calls, coffees: p.coffees, angers: p.angers,
    }));
    setTimeout(() => this.onEnd(results), 300);
  }
}
