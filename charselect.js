export const CharSelectUI = {
  render(numPlayers, charImgs, playerColors) {
    const container = document.getElementById('charsel-players');
    container.innerHTML = '';
    const chars = ['antonio', 'sara', 'simona', 'danilo'];
    const defaultNames = ['Antonio', 'Sara', 'Simona', 'Danilo'];

    for (let i = 0; i < numPlayers; i++) {
      const color = playerColors[i];
      const panel = document.createElement('div');
      panel.className = 'player-charsel';
      panel.style.setProperty('--pc', color);
      panel.dataset.color = color;

      const charOpts = chars.map((c, ci) => `
        <div class="char-option ${ci === i ? 'selected' : ''}" data-char="${c}" data-player="${i}">
          <img src="${charImgs[c]}" alt="${c}" />
          <span>${c.toUpperCase()}</span>
        </div>
      `).join('');

      panel.innerHTML = `
        <h3>PLAYER ${i + 1}</h3>
        <div class="char-options">${charOpts}</div>
        <input class="player-name-input" type="text" maxlength="12" placeholder="Nome..." value="${defaultNames[i]}" data-player="${i}" />
      `;
      container.appendChild(panel);
    }

    container.addEventListener('click', e => {
      const opt = e.target.closest('.char-option');
      if (!opt) return;
      const pi = opt.dataset.player;
      container.querySelectorAll(`.char-option[data-player="${pi}"]`).forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
    });
  },

  getConfigs() {
    const container = document.getElementById('charsel-players');
    const panels = container.querySelectorAll('.player-charsel');
    const configs = [];
    panels.forEach((panel, i) => {
      const selected = panel.querySelector('.char-option.selected');
      const nameInput = panel.querySelector('.player-name-input');
      configs.push({
        index: i,
        char: selected ? selected.dataset.char : 'antonio',
        name: nameInput ? (nameInput.value.trim() || `Player ${i + 1}`) : `Player ${i + 1}`,
        color: panel.dataset.color || '#00ff88',
      });
    });
    return configs;
  }
};
