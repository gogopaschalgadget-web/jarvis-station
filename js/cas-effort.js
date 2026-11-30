// Card size and XP: how much of Chris's own effort a card takes. The server stores `effort` and `effort_reason` per card; the numbers below are the agreed table.
export const EFFORT = {
  xs: { label: 'XS', xp: 20 },
  s: { label: 'S', xp: 40 },
  m: { label: 'M', xp: 60 },
  l: { label: 'L', xp: 100 },
  xl: { label: 'XL', xp: 160 },
};
export const REASON_MAX = 140;

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** A card's size read from a feed item: { size, label, xp, reason } or null when the size is missing or not one of the five. The reason is one plain line, cut at 140 characters. */
export function normalizeEffort(item) {
  if (!item || typeof item !== 'object') return null;
  const size = typeof item.effort === 'string' ? item.effort.trim().toLowerCase() : '';
  if (!own(EFFORT, size)) return null;
  const line = typeof item.effort_reason === 'string' ? item.effort_reason.replace(/\s+/g, ' ').trim() : '';
  const reason = line.length > REASON_MAX ? line.slice(0, REASON_MAX - 1).trimEnd() + '…' : line;
  return { size, label: EFFORT[size].label, xp: EFFORT[size].xp, reason };
}

/** The rule in force from the Desk read (`progress.xp_rule`): 'old', 'flat' or 'effort'; anything else is unknown. */
export const ruleOf = data => { const r = data && data.progress && data.progress.xp_rule; return r === 'old' || r === 'flat' || r === 'effort' ? r : null; };

/** The tag text. XP is promised only when the server says the rule is effort; otherwise (old, flat, unknown, missing) it is the plain size. */
export const effortTag = (e, rule) => (e ? (rule === 'effort' ? `${e.label} · ${e.xp} XP` : e.label) : '');

const RULES = ['old', 'flat', 'effort'];
const PICTURES = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic' };

/** What the server promises for one open card under the rule that is LIVE: { xp, upTo, rule, picture } from `xp_preview[id]`, or null when it sent nothing usable. */
export function previewOf(data, id) {
  const all = data && typeof data === 'object' && data.xp_preview && typeof data.xp_preview === 'object' ? data.xp_preview : null;
  const p = all && typeof id === 'string' && own(all, id) ? all[id] : null;
  if (!p || typeof p !== 'object') return null;
  if (!Number.isInteger(p.xp) || p.xp < 0 || p.xp > 1000 || typeof p.up_to !== 'boolean' || !RULES.includes(p.rule) || !own(PICTURES, p.picture)) return null;
  return { xp: p.xp, upTo: p.up_to, rule: p.rule, picture: p.picture, ...(p.answered_by_choice === true ? { byChoice: true } : {}) };
}

/** What the steps he ticked have already paid on this card, a whole number the phone remembers (`paid` on the promise); 0 when none. */
const paidOf = p => (p && Number.isInteger(p.paid) && p.paid > 0 && p.paid <= 1000 ? p.paid : 0);

/** A step has paid `gained` XP: take it off the card's number on screen (the server's own number moves the same way on the next read) and say whether the tag should now read "left".
 *  A choice card's number does not move when a step pays (the server counts the ticked steps in both its total and what was paid), so it is left alone and never reads "left". */
export function lowerPreview(pv, choiceCard, gained) {
  if (choiceCard || !pv || !Number.isInteger(pv.xp) || pv.answered_by_choice === true || !Number.isInteger(gained) || gained <= 0) return false;
  pv.xp = Math.max(0, pv.xp - gained);
  return true;
}

/** A tick was taken back and the server returned `back` XP: put it back on the card's number on screen (the server's own number moves the same way on the next read). The mirror of lowerPreview.
 *  A choice card's number never moved when a step paid, so it does not move now. Never above the 1000 the phone accepts. */
export function raisePreview(pv, choiceCard, back) {
  if (choiceCard || !pv || !Number.isInteger(pv.xp) || pv.answered_by_choice === true || !Number.isInteger(back) || back <= 0) return false;
  pv.xp = Math.min(1000, pv.xp + back);
  return true;
}

/** The tag on an open card. With a server promise it is exactly that: "up to 175 XP" under the old rule (a card pays for its steps and bonuses), "60 XP" under flat,
 *  "L · 100 XP" under the effort rule (the size is what pays). Without one it is the plain size, as before. */
export function promiseTag(e, p, rule, hasChoices = false) {
  if (!p) return effortTag(e, rule);
  if (hasChoices && p.rule === 'old' && !p.upTo && !p.byChoice) return 'Decision bonus only';   // a card with choices has no Done button: a tapped choice does not pay the steps
  const xp = `${p.upTo ? 'up to ' : ''}${p.xp} XP${paidOf(p) ? ' left' : ''}`;   // once ticked steps have paid, the number is what is left, and says so
  return p.rule === 'effort' && e ? `${e.label} · ${xp}` : xp;
}

/** The one line that says what the card's reveal picture will be: "Picture: Uncommon", or '' with no promise. */
export const pictureLine = p => (p ? `Picture: ${PICTURES[p.picture]}` : '');

/** What the tap on the tag explains: the card's size reason when it has one, else how the live rule pays. */
export function whyLine(e, p, hasChoices = false) {
  if (e && e.reason && (!p || p.rule === 'effort')) return e.reason;
  if (!p) return e && e.reason ? e.reason : '';
  const paid = paidOf(p);
  const sized = e && e.reason ? ' Size ' + e.label + ': ' + e.reason : '';
  if (paid && p.rule === 'old' && !p.upTo) return `${paid} XP already paid for ticked steps. ${p.xp} XP is what is left on this card. Tapping Done pays the rest, whether or not every step is ticked.` + sized;
  if (paid && p.rule === 'old') return `${paid} XP already paid for ticked steps. ${p.xp} XP is the most that is left on this card. Finishing every step pays the most.` + sized;
  if (p.rule === 'old' && !p.upTo && p.byChoice) return 'This is what tapping a choice pays. Each step you tick pays its own XP.' + sized;
  if (p.rule === 'old' && !p.upTo && hasChoices) return 'Tapping a choice pays only the decision bonus, if this card has one. It does not pay the steps.' + (e && e.reason ? ' Size ' + e.label + ': ' + e.reason : '');
  if (p.rule === 'old' && !p.upTo) return 'Tapping Done pays all of it, whether or not every step is ticked.' + (e && e.reason ? ' Size ' + e.label + ': ' + e.reason : '');
  if (p.rule === 'old') return 'Today a card pays for its steps, plus extra for a decision, for finishing it and for a revenue card. Finishing every step pays the most.' + (e && e.reason ? ' Size ' + e.label + ': ' + e.reason : '');
  if (p.rule === 'flat') return 'Every finished card pays the same.';
  return e && e.reason ? e.reason : 'No reason was given for this size.';
}

/** What a finished card paid, from a done-log row: the size and the whole number the server says was awarded, or ''. */
export function earnedTag(row) {
  const e = normalizeEffort(row);
  const n = row && Number.isInteger(row.xp_earned) && row.xp_earned >= 0 && row.xp_earned <= 1000 ? row.xp_earned : null;
  if (n == null) return '';
  return e ? `${e.label} · ${n} XP earned` : `${n} XP earned`;
}

const stepsWord = n => (n === 1 ? '1 step' : n + ' steps');
/** What a done-log row says about the steps: how many he ticked and how many the Done tap marked for him, in plain words; '' when the row carries no count.
 *  `total` is the card's number of steps when the phone still knows it. Without it only the Done count is said. A row may also carry `steps_ticked_by_you`. */
export function doneTapLine(row, total) {
  if (!row || typeof row !== 'object') return '';
  const n = own(row, 'steps_done_by_tap') ? row.steps_done_by_tap : null;
  if (!Number.isInteger(n) || n < 0 || n > 200) return '';
  const said = own(row, 'steps_ticked_by_you') && Number.isInteger(row.steps_ticked_by_you) && row.steps_ticked_by_you >= 0 && row.steps_ticked_by_you <= 200 ? row.steps_ticked_by_you : null;
  const mine = said != null ? said : (Number.isInteger(total) && total >= n && total <= 200 ? total - n : null);
  if (n === 0) return mine ? `You ticked all ${stepsWord(mine)}.` : '';
  if (mine == null) return `Done marked ${stepsWord(n)} for you.`;
  if (mine === 0) return n === 1 ? 'You ticked no steps. Done marked the 1 step.' : `You ticked no steps. Done marked all ${n} steps.`;
  return `You ticked ${stepsWord(mine)}. Done marked the other ${n}.`;
}
