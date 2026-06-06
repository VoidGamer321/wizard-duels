// ═════════════════════════════════════════════
//  SETUP
// ═════════════════════════════════════════════
const AVATARS          = ["⚡","🐍","🦁","🦅","🌙","📚","🔮","🧙","🦉","🧝"];
const COUNTER_DURATION = 5000;   // 5-second counter window

let state;
let counterInterval = null;
let isCpuMode       = false;

function freshState(names, avatars, cpuMode) {
  isCpuMode = cpuMode;
  return {
    phase: "attack",   // "attack" | "counter" | "remedium" | "resolve" | "gameover"
    players: [
      { ...PLAYERS[0], name: names[0], avatar: avatars[0],
        hp: MAX_HP, maxHp: MAX_HP, mana: MAX_MANA, maxMana: MAX_MANA,
        atkBuff: false, defBuff: 0, dragonCooldown: 0, glacisCooldown: 0, frozen: 0,
        dots: [] },
      { ...PLAYERS[1], name: names[1], avatar: avatars[1],
        hp: MAX_HP, maxHp: MAX_HP, mana: MAX_MANA, maxMana: MAX_MANA,
        atkBuff: false, defBuff: 0, dragonCooldown: 0, glacisCooldown: 0, frozen: 0,
        dots: [] },
    ],
    attacker:    0,
    pendingSpell: null,
    counterStart: null,
    counterUsed:  false,
    log:          [],
    turn:         1,
  };
}

// ═════════════════════════════════════════════
//  UTILITY
// ═════════════════════════════════════════════
function rng(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }

function hpClass(hp, maxHp) {
  const p = hp / maxHp;
  return p > 0.5 ? "hp-high" : p > 0.25 ? "hp-mid" : "hp-low";
}

function pct(val, max) { return Math.max(0, Math.min(100, (val / max) * 100)); }

function statLine(p) { return `HP ${p.hp}/${p.maxHp} | MP ${p.mana}/${p.maxMana}`; }

// Does defenceSpell count as a valid counter for attackType?
function isTypeCounter(attackType, defenceSpell, defenderPlayer) {
  if (attackType === "dragon") return false;                       // unblockable
  if (defenceSpell.type === "shield") return true;                 // Protogo counters all non-dragon
  if (defenceSpell.type === "dragon") return defenderPlayer.dragonCooldown === 0; // universal
  const needed = COUNTERS[attackType];
  return !!needed && defenceSpell.type === needed;
}

// What effect does the counter have?
//   "absorb"  = spell fully negated + rebound to attacker
//   "reflect" = 0.75× damage bounced back to attacker
//   "none"    = no counter effect, full damage goes through
function counterEffect(attackType, counterSpell) {
  if (!counterSpell || attackType === "dragon") return "none";     // dragon is unblockable
  const defIdx = 1 - state.attacker;
  if (counterSpell.type === "dragon" && state.players[defIdx].dragonCooldown === 0) return "absorb";
  if (counterSpell.type === "shield") return "absorb";             // Protogo absorbs everything
  if (counterSpell.type === "deflect") return "reflect";           // 0.75× reflect
  const needed = COUNTERS[attackType];
  if (needed && counterSpell.type === needed) return "absorb";
  return "none";
}

// ── NEW: Counter outcome randomizer ──
// 25% perfect (full absorb + rebound), 25% fail, 25% block, 25% defend
function resolveCounterOutcome(counterSpell, incomingType) {
  const roll = Math.random();
  if (roll < 0.25) return "perfect";    // 0-25%: perfect counter
  if (roll < 0.50) return "fail";       // 25-50%: counter fails
  if (roll < 0.75) return "block";      // 50-75%: block all damage
  return "defend";                      // 75-100%: defend, take half damage
}

function pushLog(msg, cls = "") {
  state.log.push({ msg, cls });
  if (state.log.length > 6) state.log.shift();
  renderLog();
}

function flash(color) {
  const el = document.getElementById("flash-overlay");
  el.className = `flash-overlay flash-${color}`;
  void el.offsetWidth;
  el.classList.add("show");
}

// ═════════════════════════════════════════════
//  RENDERING
// ═════════════════════════════════════════════
function render() {
  if (state.phase === "gameover") { renderGameOver(); return; }
  renderBattle();
}

function renderBattle() {
  const atk   = state.players[state.attacker];
  const def   = state.players[1 - state.attacker];
  const badge = document.getElementById("turn-badge");

  if (state.phase === "counter") {
    badge.className   = "turn-badge counter-badge";
    badge.textContent = `⏱ COUNTER! — ${def.name.toUpperCase()}, DEFEND NOW!`;
  } else {
    badge.className   = `turn-badge p${state.attacker}`;
    badge.textContent = `Turn ${state.turn} — ${atk.name}'s attack`;
  }

  [0, 1].forEach(renderPlayerPanel);
  renderActionPanel();
}

function renderPlayerPanel(idx) {
  const p         = state.players[idx];
  const isActive  = (state.attacker === idx && state.phase === "attack") ||
                    (state.attacker !== idx && state.phase === "counter");

  document.getElementById(`player-panel-${idx}`).className =
    `player-panel p${idx} ${isActive ? "active" : "inactive"}`;

  document.getElementById(`avatar-${idx}`).textContent  = p.avatar;
  document.getElementById(`pname-${idx}`).textContent   = p.name;

  const hpFill = document.getElementById(`hp-fill-${idx}`);
  hpFill.style.width  = pct(p.hp, p.maxHp) + "%";
  hpFill.className    = "hp-fill " + hpClass(p.hp, p.maxHp);
  document.getElementById(`hp-num-${idx}`).textContent  = `${Math.max(0,p.hp)} / ${p.maxHp}`;

  document.getElementById(`mana-fill-${idx}`).style.width = pct(p.mana, p.maxMana) + "%";
  document.getElementById(`mana-num-${idx}`).textContent  = `${p.mana} / ${p.maxMana}`;

  const badges = [];
  if (p.atkBuff)            badges.push(`<span class="status-badge atk">⚔️ ATK×2</span>`);
  if (p.defBuff > 0)        badges.push(`<span class="status-badge def">🛡️ DEF×½ (${p.defBuff})</span>`);
  if (p.dragonCooldown > 0) badges.push(`<span class="status-badge cd">🐉 CD:${p.dragonCooldown}</span>`);
  if (p.glacisCooldown > 0) badges.push(`<span class="status-badge cd">❄️ CD:${p.glacisCooldown}</span>`);
  if (p.frozen > 0)         badges.push(`<span class="status-badge frz">❄️ FROZEN</span>`);
  if (p.dots.length > 0) {
    const dotDmg = p.dots.reduce((sum, d) => sum + DOT_DAMAGE[d.level], 0);
    const dotIcons = p.dots.map(d => `<span style="margin-right:2px">${d.emoji}</span>`).join("");
    badges.push(`<span class="status-badge dot">${dotIcons}DoT ${dotDmg}/turn (${p.dots.length})</span>`);
  }
  document.getElementById(`status-${idx}`).innerHTML = badges.join("");
}

function renderLog() {
  const box = document.getElementById("battle-log-lines");
  box.innerHTML = state.log.map((l, i) =>
    `<div class="log-line ${i === state.log.length - 1 ? "new" : "old"} ${l.cls}">${l.msg}</div>`
  ).join("");
}

// ── Counter reference chart (all pairs, no highlighting) ──
function renderCounterRef() {
  const el = document.getElementById("counter-ref");
  const byType = {};
  SPELLS.forEach(s => { byType[s.type] = s; });

  const pairs = Object.entries(COUNTERS)
    .filter(([atk]) => byType[atk])
    .map(([atk, ctr]) => {
      const a = byType[atk], c = byType[ctr];
      return a && c
        ? `<span class="cr-pair" title="${a.name} → counter with ${c.name}">${a.emoji}→${c.emoji}</span>`
        : null;
    }).filter(Boolean);

  el.innerHTML =
    `<span class="cr-label">Counters (attack→use):</span> ${pairs.join("")}` +
    `<span class="special-pair" title="Protogo absorbs everything">🛡️→🌍 (all)</span>` +
    `<span class="special-pair" title="Dracones is UNBLOCKABLE">🐉→✗</span>`;
}

// ── Unified action panel ──
function renderActionPanel() {
  const actionArea   = document.getElementById("action-area");
  const remediumPanel= document.getElementById("remedium-panel");
  const counterInfo  = document.getElementById("counter-info");
  const skipBtn      = document.getElementById("skip-btn");

  if (state.phase === "remedium") {
    actionArea.classList.add("hidden");
    remediumPanel.classList.remove("hidden");
    setupRemediumPanel();
    return;
  }

  actionArea.classList.remove("hidden");
  remediumPanel.classList.add("hidden");

  if (state.phase === "counter") {
    counterInfo.classList.remove("hidden");
    skipBtn.classList.add("hidden");

    const s   = state.pendingSpell;
    const def = state.players[1 - state.attacker];
    document.getElementById("incoming-emoji").textContent = s.emoji;
    document.getElementById("incoming-name").textContent  = s.name;
    document.getElementById("incoming-type").textContent  = `[${s.type.toUpperCase()}]`;

    document.getElementById("attack-label").innerHTML =
      `<span class="action-player-name p${1-state.attacker}">${def.name}</span> — choose a counter:`;

    renderCounterRef();
    updateCounterBar();

  } else {
    counterInfo.classList.add("hidden");
    skipBtn.classList.remove("hidden");

    const atk = state.players[state.attacker];
    document.getElementById("attack-label").innerHTML =
      `<span class="action-player-name p${state.attacker}">${atk.name}</span> — choose spell:`;
  }

  renderSpellGrid("attack-spell-grid", state.phase);
}

function renderSpellGrid(gridId, mode) {
  const grid  = document.getElementById(gridId);
  const isCounterMode = mode === "counter";
  const playerIdx     = isCounterMode ? 1 - state.attacker : state.attacker;
  const player        = state.players[playerIdx];
  const incoming      = isCounterMode ? state.pendingSpell : null;

  const attackSpells  = SPELLS.filter(s => Array.isArray(s.damage));
  const utilitySpells = SPELLS.filter(s => !Array.isArray(s.damage));

  function makeBtn(s) {
    const onCooldown = s.type === "dragon" && player.dragonCooldown > 0;
    const onGlacisCD  = s.type === "ice" && player.glacisCooldown > 0;
    const noMana      = !isCounterMode && (s.manaCost || 0) > player.mana;
    
    // During counter mode: only enable spells that are valid counters or have counter effects
    let isCounterable = false;
    if (isCounterMode && incoming) {
      // Valid type counter (gets glow effect)
      if (isTypeCounter(incoming.type, s, player)) {
        isCounterable = true;
      }
      // Deflecto always works as a reflection counter
      else if (s.type === "deflect") {
        isCounterable = true;
      }
      // Utility spells that work mid-combat
      else if (s.effect && ["charge", "heal", "atk_up", "def_up", "purify"].includes(s.effect)) {
        isCounterable = true;
      }
    }
    const disabledInCounter = isCounterMode && !isCounterable;
    
    const highlight   = isCounterMode && incoming && isTypeCounter(incoming.type, s, player);
    const disabled    = (isCounterMode ? (disabledInCounter || onCooldown || onGlacisCD) : (onCooldown || onGlacisCD || noMana));

    const tags = [];
    if (onCooldown) {
      tags.push(`<span class="spell-cd">CD:${player.dragonCooldown}</span>`);
    } else if (onGlacisCD) {
      tags.push(`<span class="spell-cd">CD:${player.glacisCooldown}</span>`);
    } else if (!isCounterMode && noMana) {
      tags.push(`<span class="spell-cd no-mp">No MP</span>`);
    } else {
      if (!isCounterMode && s.manaCost > 0) tags.push(`<span class="spell-dmg">${s.manaCost}MP</span>`);
      if (!isCounterMode && Array.isArray(s.damage))
        tags.push(`<span class="spell-dmg">${s.damage[0]}–${s.damage[1]}</span>`);
    }

    return `
      <button class="spell-btn type-${s.type}${highlight ? " is-counter" : ""}${disabled ? " on-cooldown" : ""}"
              data-id="${s.id}" title="${s.description}" ${disabled ? "disabled" : ""}>
        <span class="spell-emoji">${s.emoji}</span>
        <span class="spell-name">${s.name}</span>
        ${tags.join("")}
      </button>`;
  }

  grid.innerHTML = `
    <div class="spell-section-label">⚔️ Attack</div>
    <div class="spell-grid">${attackSpells.map(makeBtn).join("")}</div>
    <div class="spell-section-label">🛡️ Utility</div>
    <div class="spell-grid">${utilitySpells.map(makeBtn).join("")}</div>`;

  grid.querySelectorAll(".spell-btn:not([disabled])").forEach(btn => {
    btn.addEventListener("click", () => {
      const spell = SPELLS.find(s => s.id === btn.dataset.id);
      if (!spell) return;
      if (isCounterMode) onCounterSpell(spell);
      else               onAttackSpell(spell);
    });
  });
}

function updateCounterBar() {
  if (!state.counterStart) return;
  const elapsed = Date.now() - state.counterStart;
  const w = Math.max(0, 100 - (elapsed / COUNTER_DURATION) * 100);
  const fill = document.getElementById("counter-bar-fill");
  if (fill) fill.style.width = w + "%";
}

// ═════════════════════════════════════════════
//  REMEDIUM PANEL
// ═════════════════════════════════════════════
function setupRemediumPanel() {
  const player = state.players[state.attacker];
  const slider = document.getElementById("heal-slider");
  const amtEl  = document.getElementById("heal-amount");
  const costEl = document.getElementById("heal-cost");
  const warnEl = document.getElementById("heal-warning");
  const confirmBtn = document.getElementById("heal-confirm");

  document.getElementById("remedium-caster").innerHTML =
    `<span class="action-player-name p${state.attacker}">${player.name}</span>`;

  const maxHealable = player.maxHp - player.hp;
  slider.max   = Math.max(1, player.mana);
  slider.value = Math.max(1, Math.min(player.mana, Math.floor(maxHealable / 2) || 1));

  function update() {
    const val      = parseInt(slider.value);
    const canAfford = val <= player.mana;
    amtEl.textContent  = val;
    costEl.textContent = val;
    warnEl.classList.toggle("hidden", canAfford);
    confirmBtn.disabled  = !canAfford || maxHealable <= 0;
    confirmBtn.textContent = `🌿 Heal ${val} HP`;
  }

  slider.oninput = update;
  update();

  const newConfirm = confirmBtn.cloneNode(true);
  confirmBtn.parentNode.replaceChild(newConfirm, confirmBtn);
  newConfirm.textContent = `🌿 Heal ${slider.value} HP`;
  newConfirm.onclick = () => {
    const val    = parseInt(slider.value);
    if (val > player.mana) return;
    player.mana -= val;
    const actual = Math.min(val * 2, maxHealable);
    player.hp    = Math.min(player.maxHp, player.hp + actual);
    flash("green");
    pushLog(`🌿 ${player.name} heals ${actual} HP! (${statLine(player)})`, "heal-line");
    endTurn();
  };

  document.getElementById("heal-cancel").onclick = () => {
    state.phase = "attack";
    renderActionPanel();
  };
}

// ═════════════════════════════════════════════
//  GAME LOGIC — TURN FLOW
// ═════════════════════════════════════════════
function onAttackSpell(spell) {
  if (state.phase !== "attack") return;
  const attacker = state.players[state.attacker];

  if (spell.type === "dragon" && attacker.dragonCooldown > 0) return;
  if ((spell.manaCost || 0) > attacker.mana) return;

  // ── Instant utility — no counter window ──
  if (spell.effect === "charge") {
    attacker.mana = Math.min(attacker.maxMana, attacker.mana + 25);
    pushLog(`🔋 ${attacker.name} charges! +25 MP → ${attacker.mana} MP`, "heal-line");
    endTurn(); return;
  }
  if (spell.effect === "heal") {
    state.phase = "remedium";
    renderActionPanel(); return;
  }
  if (spell.effect === "atk_up") {
    attacker.mana -= spell.manaCost;
    attacker.atkBuff = true;
    pushLog(`💫 ${attacker.name} casts Magicus Extremos! Next hit ×2! (${statLine(attacker)})`, "heal-line");
    endTurn(); return;
  }
  if (spell.effect === "def_up") {
    attacker.mana -= spell.manaCost;
    attacker.defBuff = Math.min(3, attacker.defBuff + 1);
    pushLog(`🔰 ${attacker.name} casts Defensio Extremos! DEF×½ 3 turns! (${statLine(attacker)})`, "heal-line");
    endTurn(); return;
  }
  if (spell.effect === "shield") {
    attacker.mana -= spell.manaCost;
    attacker.defBuff = Math.min(3, attacker.defBuff + 1);
    pushLog(`🛡️ ${attacker.name} casts Protogo! DEF×½ for 3 turns! (${statLine(attacker)})`, "heal-line");
    endTurn(); return;
  }
  if (spell.effect === "deflect") {
    attacker.mana -= spell.manaCost;
    attacker.defBuff = Math.min(3, attacker.defBuff + 1);
    pushLog(`↩️ ${attacker.name} casts Deflecto! DEF×½ for 3 turns! (${statLine(attacker)})`, "heal-line");
    endTurn(); return;
  }
  if (spell.effect === "purify") {
    attacker.mana -= spell.manaCost;
    // 15% chance to fail
    if (Math.random() < 0.15) {
      pushLog(`💧 ${attacker.name} casts Purify... but it FAILED! (${statLine(attacker)})`, "damage-line");
      endTurn(); return;
    }
    // 10% chance to backfire — freeze self WITHOUT removing debuffs
    if (Math.random() < 0.10) {
      attacker.frozen = 1;
      pushLog(`💧 ${attacker.name} casts Purify... but it backfires! ❄️ FROZEN! (debuffs remain!)`, "damage-line");
      endTurn(); return;
    }
    // Normal success — cleanse all debuffs
    attacker.dots = [];
    attacker.frozen = 0;
    attacker.atkBuff = false;
    attacker.defBuff = 0;
    pushLog(`💧 ${attacker.name} casts PURIFY! All debuffs cleansed! (${statLine(attacker)})`, "heal-line");
    endTurn(); return;
  }

  // ── Attack spell → opens counter window ──
  attacker.mana -= spell.manaCost;
  if (spell.type === "dragon") attacker.dragonCooldown = DRAGON_COOLDOWN;
  if (spell.type === "ice")    attacker.glacisCooldown = GLACIS_COOLDOWN;

  state.pendingSpell = spell;
  state.counterUsed  = false;
  state.counterStart = Date.now();
  state.phase        = "counter";

  const el = document.getElementById(`avatar-${state.attacker}`);
  if (el) { el.classList.add("cast"); setTimeout(() => el.classList.remove("cast"), 450); }

  const def = state.players[1 - state.attacker];
  if (spell.type === "dragon") {
    pushLog(`${attacker.name} casts 🐉 DRACONES! (${attacker.mana}MP left)`, "damage-line");
    pushLog(`⚠️ UNBLOCKABLE — no counter can stop it! (${statLine(def)})`, "crit-line");
  } else {
    pushLog(`${attacker.name} casts ${spell.emoji} ${spell.name}! [${spell.type.toUpperCase()}] (${attacker.mana}MP)`);
    pushLog(`⏱ ${def.name} has 5s to counter! (${statLine(def)})`, "counter-line");
  }

  render();
  startCounterTimer();
}

function startCounterTimer() {
  clearInterval(counterInterval);
  const defIdx = 1 - state.attacker;
  const defender = state.players[defIdx];

  if (defender.frozen > 0) {
    defender.frozen = 0;
    pushLog(`❄️ ${defender.name} is frozen and cannot counter!`, "damage-line");
    resolveSpell(null);
    return;
  }

  // CPU counter logic
  if (isCpuMode && defIdx === 1) {
    runCpuCounter();
  }

  counterInterval = setInterval(() => {
    updateCounterBar();
    if (Date.now() - state.counterStart >= COUNTER_DURATION) {
      clearInterval(counterInterval);
      if (state.phase === "counter") resolveSpell(null);
    }
  }, 50);
}

function onCounterSpell(spell) {
  if (state.phase !== "counter" || state.counterUsed) return;
  const defIdx   = 1 - state.attacker;
  const defender = state.players[defIdx];

  if (defender.frozen > 0) {
    pushLog(`❄️ ${defender.name} is FROZEN and can't counter!`, "damage-line");
    return;
  }

  // Dragon used as counter: check cooldown
  if (spell.type === "dragon" && defender.dragonCooldown > 0) {
    pushLog(`${defender.name} tries 🐉 Dragon — COOLDOWN (${defender.dragonCooldown})!`, "damage-line");
    return;
  }

  // VALIDATION: Only allow spells that are valid counters
  const incoming = state.pendingSpell;
  const isValidCounter = isTypeCounter(incoming.type, spell, defender) || 
                         spell.type === "deflect" ||
                         (spell.effect && ["charge", "heal", "atk_up", "def_up", "purify"].includes(spell.effect));
  if (!isValidCounter) {
    pushLog(`❌ ${spell.name} can't counter ${incoming.emoji} ${incoming.name}!`, "damage-line");
    return;
  }

  state.counterUsed = true;
  clearInterval(counterInterval);

  // Instant utility spells used in counter window: apply their buff, then take the hit
  if (spell.effect === "charge") {
    defender.mana = Math.min(defender.maxMana, defender.mana + 25);
    pushLog(`${defender.name} charges mana! (${statLine(defender)})`, "heal-line");
    resolveSpell(null); return;
  }
  if (spell.effect === "heal") {
    const autoHeal = Math.min(20, defender.maxHp - defender.hp);
    if (autoHeal > 0) {
      defender.hp += autoHeal;
      pushLog(`${defender.name} uses 🌿 Remedium mid-combat! +${autoHeal} HP`, "heal-line");
    }
    resolveSpell(null); return;
  }
  if (spell.effect === "atk_up") {
    defender.atkBuff = true;
    pushLog(`${defender.name} buffs ATK while tanking the hit! (${statLine(defender)})`, "heal-line");
    resolveSpell(null); return;
  }
  if (spell.effect === "def_up") {
    defender.defBuff = Math.min(3, defender.defBuff + 1);
    pushLog(`${defender.name} buffs DEF while tanking the hit! (${statLine(defender)})`, "heal-line");
    resolveSpell(null); return;
  }
  if (spell.effect === "purify") {
    // 15% chance to fail
    if (Math.random() < 0.15) {
      pushLog(`💧 ${defender.name} tries Purify mid-combat... but it FAILED!`, "damage-line");
      resolveSpell(null); return;
    }
    // 10% chance to backfire — freeze self WITHOUT removing debuffs
    if (Math.random() < 0.10) {
      defender.frozen = 1;
      pushLog(`💧 ${defender.name} PURIFIES mid-combat... but it backfires! ❄️ FROZEN! (debuffs remain!)`, "damage-line");
      resolveSpell(null); return;
    }
    // Normal success — cleanse all debuffs
    defender.dots = [];
    defender.frozen = 0;
    defender.atkBuff = false;
    defender.defBuff = 0;
    pushLog(`💧 ${defender.name} PURIFIES mid-combat! All debuffs cleansed!`, "heal-line");
    resolveSpell(null); return;
  }

  // Real counter spell — counters cost NO mana
  pushLog(`${defender.name} counters with ${spell.emoji} ${spell.name}!`, "counter-line");
  resolveSpell(spell);
}

function resolveSpell(counterSpell) {
  if (state.phase !== "counter") return;
  state.phase = "resolve";

  const attacker = state.players[state.attacker];
  const defender = state.players[1 - state.attacker];
  const pending  = state.pendingSpell;

  if (!Array.isArray(pending.damage)) { endTurn(); return; }

  // ── NEW: Counter outcome randomizer ──
  let outcome = "none";
  if (counterSpell) {
    outcome = resolveCounterOutcome(counterSpell, pending.type);
  }

  // Base damage with 15% crit
  let baseDmg = rng(pending.damage[0], pending.damage[1]);
  let wasCrit = false;
  if (Math.random() < CRIT_CHANCE) {
    baseDmg = Math.round(baseDmg * CRIT_MULT);
    wasCrit = true;
    pushLog(`💥 CRITICAL HIT! ×${CRIT_MULT} → ${baseDmg} base damage!`, "crit-line");
  }

  // ATK buff
  if (attacker.atkBuff) {
    baseDmg      = Math.round(baseDmg * 2);
    attacker.atkBuff = false;
    pushLog(`${attacker.name}'s power surges! ×2 → ${baseDmg} dmg!`, "damage-line");
  }

  // Determine what actually happens
  if (counterSpell && counterSpell.type === "deflect") {
    // Deflecto always reflects
    let rdmg = Math.round(baseDmg * 0.75);
    applyDefBuff(attacker, rdmg, (reduced) => {
      attacker.hp -= reduced;
      flash("blue");
      pushLog(`↩️ DEFLECTO! 0.75× reflected! ${attacker.name} takes ${reduced} dmg! (${statLine(attacker)})`, "reflect-line");
      shakeAvatar(state.attacker);
    });
  } else if (counterSpell && counterSpell.type === "shield" && pending.type === "dragon") {
    // ── NEW: Dragon vs Protogo — chance to fail based on damage taken ──
    // Base 1% + 1% per 3 damage taken (e.g., 30 damage taken = 11%)
    const damageTaken = defender.maxHp - defender.hp;
    const blockChance = Math.min(0.95, 0.01 + (damageTaken / 3) * 0.01);
    if (Math.random() < blockChance) {
      // Protogo successfully blocks Dragon!
      flash("gold");
      pushLog(`🛡️ PROTOGO BLOCKS DRAGON! 🐉 negated! (${Math.round(blockChance*100)}% chance)`, "counter-line");
      const rebound = rng(8, 15);
      attacker.hp -= rebound;
      pushLog(`${attacker.name} takes ${rebound} rebound damage! (${statLine(attacker)})`, "damage-line");
      shakeAvatar(state.attacker);
    } else {
      // Protogo fails against Dragon!
      flash("red");
      pushLog(`🛡️ Protogo FAILED against Dragon! 🐉 breaks through! (${Math.round(blockChance*100)}% chance)`, "damage-line");
      defender.hp -= baseDmg;
      pushLog(`🐉 ${pending.name} HITS ${defender.name} for ${baseDmg} dmg! (${statLine(defender)})`, "damage-line");
      shakeAvatar(1 - state.attacker);
    }
  } else if (outcome === "perfect") {
    // Perfect counter — full absorb + half-damage rebound (only on perfect, never on block/defend)
    flash("gold");
    if (counterSpell?.type === "dragon") {
      state.players[1 - state.attacker].dragonCooldown = DRAGON_COOLDOWN;
      pushLog(`🐉 DRAGON ABSORBS ${pending.emoji}! Negated! (CD:${DRAGON_COOLDOWN})`, "counter-line");
    } else if (counterSpell?.type === "shield") {
      pushLog(`🛡️ PROTOGO ABSORBS ${pending.emoji}! Perfect block!`, "counter-line");
    } else {
      pushLog(`✨ PERFECT COUNTER! ${pending.emoji} absorbed — ZERO damage!`, "counter-line");
    }
    const rebound = Math.round(baseDmg * 0.5);
    attacker.hp -= rebound;
    pushLog(`${attacker.name} takes ${rebound} rebound damage! (${statLine(attacker)})`, "damage-line");
    shakeAvatar(state.attacker);
  } else if (outcome === "fail") {
    // Counter fails — full damage to defender
    flash("red");
    pushLog(`❌ COUNTER FAILED! ${counterSpell?.emoji || ""} ${counterSpell?.name || ""} doesn't work!`, "damage-line");
    let dmg = baseDmg;
    if (defender.defBuff > 0) {
      dmg = Math.round(dmg * 0.5);
      defender.defBuff = Math.max(0, defender.defBuff - 1);
      pushLog(`${defender.name}'s DEF×½ reduces the blow! → ${dmg}`, "heal-line");
    }
    defender.hp -= dmg;
    pushLog(`${pending.emoji} ${pending.name} hits ${defender.name} for ${dmg} dmg! (${statLine(defender)})`, "damage-line");
    shakeAvatar(1 - state.attacker);
  } else if (outcome === "block") {
    // Block all damage — no damage to either
    flash("blue");
    pushLog(`🛡️ COUNTER BLOCKS! ${pending.emoji} completely blocked! Zero damage!`, "counter-line");
  } else if (outcome === "defend") {
    // Defend — take half damage
    flash("orange");
    let dmg = Math.round(baseDmg * 0.5);
    if (defender.defBuff > 0) {
      dmg = Math.round(dmg * 0.5);
      defender.defBuff = Math.max(0, defender.defBuff - 1);
      pushLog(`${defender.name}'s DEF×½ reduces the blow! → ${dmg}`, "heal-line");
    }
    defender.hp -= dmg;
    pushLog(`🛡️ COUNTER DEFENDS! ${defender.name} takes half damage: ${dmg}! (${statLine(defender)})`, "damage-line");
    shakeAvatar(1 - state.attacker);
  } else {
    // No counter — full damage
    let dmg = baseDmg;
    if (defender.defBuff > 0) {
      dmg = Math.round(dmg * 0.5);
      defender.defBuff = Math.max(0, defender.defBuff - 1);
      pushLog(`${defender.name}'s DEF×½ reduces the blow! → ${dmg}`, "heal-line");
    }
    defender.hp -= dmg;
    flash("red");
    pushLog(`${pending.emoji} ${pending.name} hits ${defender.name} for ${dmg} dmg! (${statLine(defender)})`, "damage-line");
    shakeAvatar(1 - state.attacker);
  }

  attacker.hp = Math.max(0, attacker.hp);
  defender.hp = Math.max(0, defender.hp);

  if (defender.hp <= 0) { endGame(state.attacker); return; }
  if (attacker.hp <= 0) { endGame(1 - state.attacker); return; }

  // Glacis freeze — only applies if spell was NOT blocked
  const wasBlocked = (outcome === "perfect" || outcome === "block");
  if (pending.type === "ice" && !wasBlocked) {
    defender.frozen = 1;
    pushLog(`❄️ ${defender.name} is frozen! Next counter blocked!`, "damage-line");
  }

  // Apply DoT — only if spell was NOT blocked/absorbed
  if (pending.dotLevel && pending.dotLevel > 0 && !wasBlocked) {
    const lvl = pending.dotLevel;
    const sameType = pending.type;
    const sameIdx = defender.dots.findIndex(d => d.type === sameType);
    if (sameIdx >= 0) {
      defender.dots.splice(sameIdx, 1);
      const newLvl = Math.min(3, lvl + 1);
      defender.dots.push({ type: sameType, emoji: pending.emoji, level: newLvl, turns: DOT_DURATION });
      pushLog(`☠️ ${defender.name}'s ${pending.emoji} DoT INTENSIFIES! Level ${lvl} → ${newLvl} (${DOT_DAMAGE[newLvl]}/turn)`, "damage-line");
    } else {
      defender.dots.push({ type: sameType, emoji: pending.emoji, level: lvl, turns: DOT_DURATION });
      pushLog(`☠️ ${defender.name} is afflicted by ${pending.emoji} DoT! (${DOT_DAMAGE[lvl]}/turn for ${DOT_DURATION} turns)`, "damage-line");
    }
  }

  // ── EXPANDED: Elemental counter-cleansing ──
  // Water removes Fire DoT, Fire removes Ice (no ice DoT but prevents freeze), Ground removes Electric DoT
  if (counterSpell) {
    // Water counters fire
    if (counterSpell.type === "water") {
      const fireIdx = defender.dots.findIndex(d => d.type === "fire");
      if (fireIdx >= 0) {
        defender.dots.splice(fireIdx, 1);
        pushLog(`💧 Water extinguishes the 🔥 fire DoT!`, "heal-line");
      }
    }
    // Fire counters ice (removes ice type DoT if any, though ice typically doesn't have DoT)
    if (counterSpell.type === "fire") {
      const iceIdx = defender.dots.findIndex(d => d.type === "ice");
      if (iceIdx >= 0) {
        defender.dots.splice(iceIdx, 1);
        pushLog(`🔥 Fire melts the ❄️ ice DoT!`, "heal-line");
      }
    }
    // Ground removes electric
    if (counterSpell.type === "ground") {
      const elecIdx = defender.dots.findIndex(d => d.type === "electric");
      if (elecIdx >= 0) {
        defender.dots.splice(elecIdx, 1);
        pushLog(`🪨 Ground absorbs the ⚡ electric DoT!`, "heal-line");
      }
    }
    // Electric counters water (removes water type DoT if any)
    if (counterSpell.type === "electric") {
      const waterIdx = defender.dots.findIndex(d => d.type === "water");
      if (waterIdx >= 0) {
        defender.dots.splice(waterIdx, 1);
        pushLog(`⚡ Electric evaporates the 💧 water DoT!`, "heal-line");
      }
    }
  }

  endTurn();
}

// Apply defBuff reduction and run callback with final damage value
function applyDefBuff(target, dmg, callback) {
  if (target.defBuff > 0) {
    dmg = Math.round(dmg * 0.5);
    target.defBuff = Math.max(0, target.defBuff - 1);
  }
  callback(dmg);
}

function shakeAvatar(idx) {
  const el = document.getElementById(`avatar-${idx}`);
  if (!el) return;
  el.classList.add("shake");
  setTimeout(() => el.classList.remove("shake"), 400);
}

function skipTurn() {
  if (state.phase !== "attack") return;
  const atk = state.players[state.attacker];
  pushLog(`${atk.name} skips. (${statLine(atk)})`, "");
  endTurn();
}

function endTurn() {
  state.pendingSpell = null;
  state.counterUsed  = false;
  state.counterStart = null;

  const nextIdx    = 1 - state.attacker;
  const nextPlayer = state.players[nextIdx];

  // Dragon cooldown ticks for the player who is about to take their turn
  if (nextPlayer.dragonCooldown > 0) {
    nextPlayer.dragonCooldown--;
    if (nextPlayer.dragonCooldown === 0)
      pushLog(`🐉 ${nextPlayer.name}'s Dragon is ready!`, "heal-line");
  }
  if (nextPlayer.glacisCooldown > 0) {
    nextPlayer.glacisCooldown--;
    if (nextPlayer.glacisCooldown === 0)
      pushLog(`❄️ ${nextPlayer.name}'s Glacis is ready!`, "heal-line");
  }

  // Process DoT ticks on the player whose turn is starting
  if (nextPlayer.dots.length > 0) {
    let dotTotal = 0;
    for (const dot of nextPlayer.dots) {
      const dmg = DOT_DAMAGE[dot.level];
      nextPlayer.hp -= dmg;
      dotTotal += dmg;
      dot.turns--;
    }
    nextPlayer.dots = nextPlayer.dots.filter(d => d.turns > 0);
    pushLog(`☠️ ${nextPlayer.name} takes ${dotTotal} DoT damage! (${statLine(nextPlayer)})`, "damage-line");
    if (nextPlayer.dots.length === 0) pushLog(`☠️ DoT faded!`, "heal-line");
    if (nextPlayer.hp <= 0) { endGame(1 - nextIdx); return; }
    nextPlayer.hp = Math.max(0, nextPlayer.hp);
  }

  // +10 mana regen for next player
  nextPlayer.mana = Math.min(nextPlayer.maxMana, nextPlayer.mana + 10);

  state.attacker = nextIdx;
  state.turn    += 1;
  state.phase    = "attack";

  pushLog(`─ ${nextPlayer.name}'s turn (+10MP) — ${statLine(nextPlayer)} ─`);
  render();

  // CPU turn
  if (isCpuMode && nextIdx === 1) {
    runCpuAttack();
  }
}

function endGame(winnerIdx) {
  state.phase = "gameover";
  render();
}

// ═════════════════════════════════════════════
//  GAME-OVER SCREEN
// ═════════════════════════════════════════════
function renderGameOver() {
  document.getElementById("screen-battle").classList.add("hidden");
  document.getElementById("screen-gameover").classList.remove("hidden");

  const winner = state.players.find(p => p.hp > 0);
  const loser  = state.players.find(p => p.hp <= 0);

  document.getElementById("go-icon").textContent   = winner?.avatar ?? "💀";
  document.getElementById("go-title").textContent  = winner ? `${winner.name} Wins!` : "Draw!";
  document.getElementById("go-winner").textContent = winner && loser ? `${winner.name} defeated ${loser.name}!` : "";
  document.getElementById("go-score").innerHTML    = state.players.map(p =>
    `<div>${p.avatar} ${p.name} — HP: ${Math.max(0,p.hp)}/${p.maxHp} | MP: ${p.mana}/${p.maxMana}</div>`
  ).join("");
}

// ═════════════════════════════════════════════
//  CPU AI
// ═════════════════════════════════════════════
function runCpuAttack() {
  const cpu = state.players[1];
  const human = state.players[0];

  // Small delay so the human can see the turn switch
  setTimeout(() => {
    if (state.phase !== "attack" || state.attacker !== 1) return;

    const available = SPELLS.filter(s => {
      if (s.type === "dragon" && cpu.dragonCooldown > 0) return false;
      if (s.type === "ice" && cpu.glacisCooldown > 0) return false;
      if ((s.manaCost || 0) > cpu.mana) return false;
      return true;
    });

    if (available.length === 0) {
      skipTurn();
      return;
    }

    // Priority 1: Purify if has debuffs (DoTs, frozen, defBuff, atkBuff)
    const hasDebuffs = cpu.dots.length > 0 || cpu.frozen > 0 || cpu.defBuff > 0 || cpu.atkBuff;
    if (hasDebuffs && cpu.mana >= 50) {
      const purify = SPELLS.find(s => s.id === "purify");
      if (purify && available.includes(purify)) {
        onAttackSpell(purify);
        return;
      }
    }

    // Priority 2: Attack! CPU is aggressive
    const attacks = available.filter(s => Array.isArray(s.damage));
    if (attacks.length > 0) {
      // Prefer attacks with DoT
      const dotAttacks = attacks.filter(s => s.dotLevel);
      if (dotAttacks.length > 0 && Math.random() < 0.7) {
        const pick = dotAttacks[Math.floor(Math.random() * dotAttacks.length)];
        onAttackSpell(pick);
        return;
      }
      // Otherwise pick highest damage spell
      const best = attacks.reduce((a, b) => (b.damage[0] + b.damage[1]) > (a.damage[0] + a.damage[1]) ? b : a);
      onAttackSpell(best);
      return;
    }

    // Priority 3: Charge if low mana
    if (cpu.mana < 30) {
      const charge = SPELLS.find(s => s.id === "magic_charge");
      if (charge && available.includes(charge)) {
        onAttackSpell(charge);
        return;
      }
    }

    // Priority 4: Def buff if under pressure
    if (cpu.hp < cpu.maxHp * 0.5 && cpu.mana >= 25) {
      const def = SPELLS.find(s => s.id === "defensio_extremos");
      if (def && available.includes(def)) {
        onAttackSpell(def);
        return;
      }
    }

    // Priority 5: Heal if VERY low HP (only if no attacks available)
    if (cpu.hp < cpu.maxHp * 0.25 && cpu.mana >= 1) {
      const heal = SPELLS.find(s => s.id === "remedium");
      if (heal && available.includes(heal)) {
        // Auto-heal for CPU (can't open slider panel)
        const val = Math.min(cpu.mana, Math.floor((cpu.maxHp - cpu.hp) / 2) || 1);
        cpu.mana -= val;
        const actual = Math.min(val * 2, cpu.maxHp - cpu.hp);
        cpu.hp += actual;
        pushLog(`🌿 ${cpu.name} heals ${actual} HP! (${statLine(cpu)})`, "heal-line");
        endTurn();
        return;
      }
    }
    // Fallback: random available
    const pick = available[Math.floor(Math.random() * available.length)];
    onAttackSpell(pick);
  }, 800);
}

function runCpuCounter() {
  const cpu = state.players[1];
  const incoming = state.pendingSpell;

  // 50% chance to miss counter entirely
  if (Math.random() < 0.50) {
    setTimeout(() => {
      if (state.phase !== "counter" || state.counterUsed) return;
      pushLog(`🐍 ${cpu.name} hesitates... no counter!`, "counter-line");
    }, 1000 + rng(0, 2000));
    return;
  }

  setTimeout(() => {
    if (state.phase !== "counter" || state.counterUsed) return;

    const available = SPELLS.filter(s => {
      if (s.type === "dragon" && cpu.dragonCooldown > 0) return false;
      if (s.type === "ice" && cpu.glacisCooldown > 0) return false;
      if ((s.manaCost || 0) > cpu.mana) return false;
      return true;
    });

    if (available.length === 0) return;

    // Priority 1: Purify if has debuffs (since incoming may add more)
    const hasDebuffs = cpu.dots.length > 0 || cpu.frozen > 0;
    if (hasDebuffs && cpu.mana >= 50) {
      const purify = SPELLS.find(s => s.id === "purify");
      if (purify && available.includes(purify)) {
        onCounterSpell(purify);
        return;
      }
    }

    // Priority 2: If frozen, can't counter anyway
    if (cpu.frozen > 0) return;

    // Priority 3: Check if any counter spell is available
    const counterSpells = available.filter(s => isTypeCounter(incoming.type, s, cpu));
    if (counterSpells.length > 0) {
      const pick = counterSpells[Math.floor(Math.random() * counterSpells.length)];
      onCounterSpell(pick);
      return;
    }

    // Priority 4: Deflecto if available
    const deflecto = SPELLS.find(s => s.id === "deflecto");
    if (deflecto && available.includes(deflecto)) {
      onCounterSpell(deflecto);
      return;
    }

    // Priority 5: Protogo if available
    const protogo = SPELLS.find(s => s.id === "protogo");
    if (protogo && available.includes(protogo)) {
      onCounterSpell(protogo);
      return;
    }

    // Priority 6: Def buff if available
    const defBuff = SPELLS.find(s => s.id === "defensio_extremos");
    if (defBuff && available.includes(defBuff)) {
      onCounterSpell(defBuff);
      return;
    }

    // Priority 7: Heal if low HP
    if (cpu.hp < cpu.maxHp * 0.4) {
      const heal = SPELLS.find(s => s.id === "remedium");
      if (heal && available.includes(heal)) {
        onCounterSpell(heal);
        return;
      }
    }

    // Fallback: random
    const pick = available[Math.floor(Math.random() * available.length)];
    onCounterSpell(pick);
  }, 1000 + rng(0, 2500));
}

// ═════════════════════════════════════════════
//  SETUP SCREEN
// ═════════════════════════════════════════════
function renderSetup() {
  document.getElementById("screen-setup").classList.remove("hidden");
  document.getElementById("screen-battle").classList.add("hidden");
  document.getElementById("screen-gameover").classList.add("hidden");

  [0, 1].forEach(idx => {
    const row = document.getElementById(`avatar-row-${idx}`);
    row.innerHTML = AVATARS.map((av, i) =>
      `<button class="avatar-btn${i === idx ? " selected" : ""}" data-avatar="${av}">${av}</button>`
    ).join("");
    row.querySelectorAll(".avatar-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        row.querySelectorAll(".avatar-btn").forEach(b => b.classList.remove("selected"));
        btn.classList.add("selected");
      });
    });
  });
}

function startGame(cpuMode) {
  const names = [
    document.getElementById("p1-name-input").value.trim() || "Player 1",
    document.getElementById("p2-name-input").value.trim() || (cpuMode ? "Dark Wizard" : "Player 2"),
  ];
  const avatars = [0, 1].map(idx => {
    const sel = document.querySelector(`#avatar-row-${idx} .avatar-btn.selected`);
    return sel ? sel.dataset.avatar : AVATARS[idx];
  });

  state = freshState(names, avatars, cpuMode);

  document.getElementById("screen-setup").classList.add("hidden");
  document.getElementById("screen-battle").classList.remove("hidden");

  const modeStr = cpuMode ? "(VS CPU)" : "";
  pushLog(`⚡ ${names[0]} vs ${names[1]} ${modeStr} — Duel! (HP:${MAX_HP} MP:${MAX_MANA})`);
  pushLog(`🐉 Dracones · 🛡️ Protogo · 💥 15% crit · 💧 Purify · ☠️ DoT`);
  render();
}

// ═════════════════════════════════════════════
//  INIT
// ═════════════════════════════════════════════
document.addEventListener("DOMContentLoaded", () => {
  renderSetup();
  document.getElementById("btn-start-game").addEventListener("click", () => startGame(false));
  document.getElementById("btn-start-cpu").addEventListener("click", () => startGame(true));
  document.getElementById("skip-btn").addEventListener("click", skipTurn);
  document.getElementById("btn-restart").addEventListener("click", () => {
    clearInterval(counterInterval);
    document.getElementById("screen-gameover").classList.add("hidden");
    renderSetup();
  });
});
