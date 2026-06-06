// ─────────────────────────────────────────────
//  CONSTANTS
// ─────────────────────────────────────────────
const MAX_HP          = 300;
const MAX_MANA        = 150;
const DRAGON_COOLDOWN = 3;
const GLACIS_COOLDOWN = 3;
const CRIT_CHANCE     = 0.15;   // 15 % chance on any attack spell
const CRIT_MULT       = 1.5;    // ×1.5 damage on crit

const DOT_DAMAGE      = { 1: 3, 2: 5, 3: 10 };  // DoT damage per level
const DOT_DURATION    = 5;                       // turns a DoT lasts

// ─────────────────────────────────────────────
//  SPELL DEFINITIONS
//  manaCost = min-damage for attack spells; fixed for utility
// ─────────────────────────────────────────────
const SPELLS = [
  // ── Attack spells ──
  { id: "dracones",          name: "Dracones",          type: "dragon",   emoji: "🐉", damage: [55, 75], manaCost: 55, dotLevel: 3, description: "Dragon breath burns for 10/turn (5 turns). UNBLOCKABLE! (55 MP)" },
  { id: "bombarda",          name: "Bombarda",           type: "bomb",     emoji: "💣", damage: [50, 65], manaCost: 50, description: "Massive explosion! Countered by Protogo. (50 MP)" },
  { id: "incendo",           name: "Incendo",            type: "fire",     emoji: "🔥", damage: [40, 55], manaCost: 40, dotLevel: 1, description: "Burns for 3/turn (5 turns). Counters Ice. (40 MP)" },
  { id: "glacis",            name: "Glacis",             type: "ice",      emoji: "❄️", damage: [40, 55], manaCost: 40, description: "Freezes opponent — they can't counter next turn! 3-turn CD. (40 MP)" },
  { id: "illumino",          name: "Illumino",           type: "light",    emoji: "✨", damage: [38, 52], manaCost: 38, description: "Light counters Dark. (38 MP)" },
  { id: "obscurus",          name: "Obscurus",           type: "dark",     emoji: "🌑", damage: [42, 58], manaCost: 42, description: "Dark counters Ground. (42 MP)" },
  { id: "solum",             name: "Solum",              type: "ground",   emoji: "🪨", damage: [35, 50], manaCost: 35, description: "Ground counters Electric. (35 MP)" },
  { id: "electricus",        name: "Electricus",         type: "electric", emoji: "⚡", damage: [45, 60], manaCost: 45, dotLevel: 2, description: "Shocks for 5/turn (5 turns). Counters Water. (45 MP)" },
  { id: "aquamente",         name: "Aquamente",          type: "water",    emoji: "💧", damage: [38, 52], manaCost: 38, description: "Water counters Fire. (38 MP)" },
  { id: "gladius",           name: "Gladius",            type: "blade",    emoji: "⚔️", damage: [42, 58], manaCost: 42, description: "Blade countered by Deflecto. (42 MP)" },

  // ── Utility / Defence spells ──
  { id: "protogo",           name: "Protogo",            type: "shield",   emoji: "🛡️", damage: 0, manaCost: 20, effect: "shield",   description: "Counters ALL spells including Dracones! (20 MP)" },
  { id: "deflecto",          name: "Deflecto",           type: "deflect",  emoji: "↩️", damage: 0, manaCost: 20, effect: "deflect",  description: "Reflects 0.75× damage back to attacker. (20 MP)" },
  { id: "magicus_extremos",  name: "Magicus Extremos",   type: "buff_atk", emoji: "💫", damage: 0, manaCost: 25, effect: "atk_up",   description: "Your next attack deals ×2 damage. (25 MP)" },
  { id: "defensio_extremos", name: "Defensio Extremos",  type: "buff_def", emoji: "🔰", damage: 0, manaCost: 25, effect: "def_up",   description: "Halves all damage taken for 3 turns. (25 MP)" },
  { id: "remedium",          name: "Remedium",           type: "heal",     emoji: "🌿", damage: 0, manaCost: 1,  effect: "heal",     description: "Spend MP to restore 2 HP per MP. (1 MP = 2 HP)" },
  { id: "magic_charge",      name: "Magic Charge",       type: "charge",   emoji: "🔋", damage: 0, manaCost: 0,  effect: "charge",   description: "Restores 25 MP and ends your turn." },
  { id: "purify",            name: "Purify",             type: "cleanse",  emoji: "💧", damage: 0, manaCost: 50, effect: "purify",   description: "Cleanses ALL DoTs, frozen status, and debuffs! (50 MP)" },
];

// ─────────────────────────────────────────────
//  TYPE COUNTER CHART
//  COUNTERS[attackType] = defenceType that fully absorbs it
//
//  🛡️ Protogo (shield) counters ALL types including 🐉 dragon — handled in code.
//  🐉 Dracones is UNBLOCKABLE — no counter works against it.
//  ↩️ Deflecto reflects 0.75× damage (always).
// ─────────────────────────────────────────────
const COUNTERS = {};

(function buildCounters() {
  // "fire->ice->light->dark->ground->electric->water->fire"
  // X→Y means X counters Y attack: COUNTERS[Y] = X
  const chain = [
    ["fire",     "ice"],
    ["ice",      "light"],
    ["light",    "dark"],
    ["dark",     "ground"],
    ["ground",   "electric"],
    ["electric", "water"],
    ["water",    "fire"],
  ];
  for (const [counter, attacked] of chain) {
    COUNTERS[attacked] = counter;
  }
  // Dragon is UNBLOCKABLE — no entry in COUNTERS for dragon attack
  // Utility pairs (for reference chart)
  COUNTERS["blade"]    = "deflect";   // Deflecto deflects Gladius
  COUNTERS["buff_atk"] = "buff_def";
  COUNTERS["buff_def"] = "buff_atk";
  // Shield (Protogo) counters everything including dragon — handled in counterEffect
})();

// ─────────────────────────────────────────────
//  PLAYER CONFIG
// ─────────────────────────────────────────────
const PLAYERS = [
  { id: 0, label: "Player 1", color: "#c0392b", colorAlt: "#e74c3c", avatar: "⚡", house: "Gryffindor" },
  { id: 1, label: "Player 2", color: "#1a7a3a", colorAlt: "#27ae60", avatar: "🐍", house: "Slytherin"  },
];
