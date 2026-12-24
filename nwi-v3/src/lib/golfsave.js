// src/lib/golfsave.js
// The golf round in progress, kept on this phone so leaving the app never loses it.
const KEY = "nwi_golf_round", BACK_IN = 12 * 3600 * 1000; // reopen the game by itself for 12 hours; after that, offer Resume

export function savedRound() { try { const r = JSON.parse(localStorage.getItem(KEY)); return r?.v === 2 && Array.isArray(r.holes) && Array.isArray(r.strokes) ? r : null; } catch (e) { return null; } }
// open is false once the player has chosen to leave the game.
export function keepRound(round, open) { round.open = open; round.at = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(round)); } catch (e) { /* storage is full or blocked */ } }
export function dropRound() { try { localStorage.removeItem(KEY); } catch (e) { /* storage is blocked */ } }
export const justLeft = (round) => !!round?.open && Date.now() - round.at < BACK_IN;
