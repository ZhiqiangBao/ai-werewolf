import { deathCauses, type DeathCause } from '../../packages/protocol/src/death-glyphs';
import { deriveWarReportAndResources, type AttributedQuote, type DerivedResources, type WarReportItem } from '../../packages/protocol/src/war-report';
import type { Fact, Script } from './project';

export interface ReplayState {
  day: number;
  phase: string;
  alive: Set<number>;
  deaths: Map<number, DeathCause[]>;
  revealed: Map<number, string>;
  alignments: Map<number, 'wolf' | 'good'>;
  sheriff: number | null;
  candidates: Set<number>;
  withdrawn: Set<number>;
  election: boolean;
  lastVote?: Fact;
  recent: Fact[];
  warReport: WarReportItem[];
  resources: DerivedResources;
  quotes: AttributedQuote[];
  result: any;
}

export function replay(script: Script, seq: number): ReplayState {
  const state: ReplayState = {
    day: 0,
    phase: 'setup',
    alive: new Set(script.cast.map((s) => s.seat)),
    sheriff: null,
    deaths: new Map(),
    revealed: new Map(),
    alignments: new Map(),
    candidates: new Set(),
    withdrawn: new Set(),
    election: false,
    recent: [],
    warReport: [],
    resources: {
      witch: { known: false },
      guard: { known: false, lastProtected: null },
      merchant: { known: false, gifted: null, waitedNights: 0 },
      inspections: [],
      firstRoleTriggers: new Map(),
    },
    quotes: [],
    result: null,
  };
  const pendingDeaths = new Map<number, DeathCause[]>();
  const prefixEvents: Fact[] = [];

  for (const e of script.events) {
    if (e.sourceSeq > seq) break;
    prefixEvents.push(e);
    state.day = e.day;
    state.phase = e.phase;
    const p = e.data;
    if (e.type === 'sheriff.start') {
      state.election = true;
      state.candidates.clear();
      state.withdrawn.clear();
    }
    if (e.type === 'sheriff.signup' || e.type === 'sheriff.resume') {
      state.election = true;
      state.candidates = new Set(p.candidates ?? []);
      if (e.type === 'sheriff.resume' && Array.isArray(p.withdrawn)) {
        state.withdrawn = new Set(p.withdrawn);
      }
    }
    if (e.type === 'sheriff.withdraw') state.withdrawn.add(p.seat);
    if (e.type === 'sheriff.elected' && typeof p.seat === 'number') {
      state.sheriff = p.seat;
      state.election = false;
    }
    if (['sheriff.none', 'sheriff.lost'].includes(e.type)) {
      state.election = false;
      state.sheriff = null;
    }
    if (e.type === 'sheriff.postponed') state.election = false;
    if (e.type === 'vote.result') {
      state.lastVote = e;
      if (p.kind === 'sheriff' && p.outcome === 'elected') {
        state.sheriff = p.seat;
        state.election = false;
      } else if (p.kind === 'sheriff' && p.outcome === 'pk' && Array.isArray(p.seats)) {
        state.candidates = new Set(p.seats);
      }
      if (p.kind === 'exile' && p.outcome === 'exile') {
        state.alive.delete(p.seat);
        state.deaths.set(p.seat, ['exile']);
        if (e.audience === 'public' && typeof p.seat === 'number' && typeof p.role === 'string') state.revealed.set(p.seat, p.role);
      }
      if (p.kind === 'exile' && p.outcome === 'revealed' && typeof p.seat === 'number') {
        state.revealed.set(p.seat, 'idiot');
        if (state.sheriff === p.seat) state.sheriff = null;
      }
      if (e.audience === 'public' && p.kind === 'exile' && p.outcome === 'deferred' && p.role === 'blood_moon_apostle' && typeof p.seat === 'number') {
        state.revealed.set(p.seat, p.role);
      }
    }
    if (['exile', 'explode', 'wolf.explode'].includes(e.type)) {
      state.alive.delete(p.seat);
      state.deaths.set(p.seat, [e.type === 'exile' ? 'exile' : 'explode']);
      if (e.audience === 'public' && e.type === 'exile' && typeof p.seat === 'number' && typeof p.role === 'string') state.revealed.set(p.seat, p.role);
    }
    if (['hunter.shot', 'wolf_king.shot', 'shot'].includes(e.type)) {
      state.alive.delete(p.target);
      state.deaths.set(p.target, ['shot']);
    }
    if (e.audience === 'public' && e.type === 'wolf_beauty.charm') {
      if (typeof p.target === 'number') { state.alive.delete(p.target); state.deaths.set(p.target, ['charm']); }
      if (typeof p.actor === 'number') state.revealed.set(p.actor, 'wolf_beauty');
    }
    if (e.audience === 'public' && e.type === 'cupid.lover_death' && typeof p.target === 'number') {
      state.alive.delete(p.target);
      state.deaths.set(p.target, ['lover']);
    }
    if (e.audience === 'public' && e.type === 'knight.duel' && typeof p.actor === 'number') state.revealed.set(p.actor, 'knight');
    if (e.audience === 'public' && e.type === 'blood_moon.defer' && typeof p.seat === 'number') state.revealed.set(p.seat, 'blood_moon_apostle');
    if (e.audience === 'public' && (e.type === 'knight.duel.wolf' || e.type === 'knight.duel.good') && typeof p.seat === 'number') {
      state.alive.delete(p.seat); state.deaths.set(p.seat, ['duel']);
    }
    if (e.audience === 'public' && (e.type === 'knight.duel.wolf' || e.type === 'knight.duel.good') && typeof p.target === 'number') {
      state.alignments.set(p.target, e.type === 'knight.duel.wolf' ? 'wolf' : 'good');
    }
    const ownPrivate = script.perspective === 'player' && typeof script.playerSeat === 'number' &&
      Array.isArray(e.audience) && e.audience.includes(script.playerSeat);
    if (ownPrivate && ['gargoyle.result', 'wolf_witch.result', 'pure_white.result'].includes(e.type) && typeof p.target === 'number' && typeof p.role === 'string') {
      state.revealed.set(p.target, p.role);
    }
    if (ownPrivate && e.type === 'gravekeeper.result' && typeof p.target === 'number' && (p.alignment === 'wolf' || p.alignment === 'good')) {
      state.alignments.set(p.target, p.alignment);
    }
    if (ownPrivate && e.type === 'seer.result' && typeof p.target === 'number' && (p.result === 'wolf' || p.result === 'good')) {
      state.alignments.set(p.target, p.result);
    }
    if (e.audience === 'public' && e.type === 'white_wolf_king.take' && typeof p.target === 'number') {
      state.alive.delete(p.target);
      state.deaths.set(p.target, deathCauses('white_wolf_king', [...(pendingDeaths.get(p.target) ?? []), 'white_wolf_king'], script.perspective === 'god'));
      if (typeof p.actor === 'number') state.revealed.set(p.actor, 'white_wolf_king');
    }
    if (e.audience === 'public' && (e.type === 'wolf_king.shot' || e.type === 'wolf_king.shot_missed') && typeof p.shooter === 'number') {
      state.revealed.set(p.shooter, typeof p.role === 'string' ? p.role : 'wolf_king');
    }
    if (e.audience === 'public' && e.type === 'wolf_king.decline' && typeof p.seat === 'number') {
      state.revealed.set(p.seat, typeof p.role === 'string' ? p.role : 'wolf_king');
    }
    if (e.audience === 'public' && (e.type === 'hunter.shot' || e.type === 'hunter.shot_missed') && typeof p.shooter === 'number') {
      state.revealed.set(p.shooter, typeof p.role === 'string' ? p.role : 'hunter');
    }
    if (e.audience === 'public' && e.type === 'hunter.decline' && typeof p.seat === 'number') {
      state.revealed.set(p.seat, typeof p.role === 'string' ? p.role : 'hunter');
    }
    if (e.audience === 'public' && e.type === 'idiot.flip' && typeof p.seat === 'number') {
      state.revealed.set(p.seat, typeof p.role === 'string' ? p.role : 'idiot');
    }
    if (e.audience === 'public' && (e.type === 'explode' || e.type === 'wolf.explode') && typeof p.seat === 'number') {
      state.revealed.set(p.seat, typeof p.role === 'string' ? p.role : 'werewolf');
    }
    if (e.type === 'night.resolution' && script.perspective === 'god') {
      pendingDeaths.clear();
      for (const death of p.deaths ?? []) {
        const seat = typeof death === 'number' ? death : death.seat;
        const causes = typeof death === 'number' ? [] : death.causes ?? [];
        pendingDeaths.set(seat, deathCauses('night', causes, true));
      }
    }
    if (e.type === 'dawn') {
      if (e.audience === 'public' && Array.isArray(p.revealedRoles)) {
        for (const role of p.revealedRoles) if (role && typeof role.seat === 'number' && typeof role.role === 'string') state.revealed.set(role.seat, role.role);
      }
      for (const seat of p.deaths ?? []) {
        state.alive.delete(seat);
        if (!state.deaths.has(seat)) state.deaths.set(seat, pendingDeaths.get(seat) ?? ['night']);
      }
      pendingDeaths.clear();
    }
    if (e.type === 'badge.transfer') state.sheriff = p.to;
    if (['badge.tear', 'badge.lost'].includes(e.type)) state.sheriff = null;
    if (e.type === 'game.end') {
      state.result = p.result;
      state.election = false;
    }
    const mergedDuplicate = e.spoken === false && ['exile', 'idiot.flip', 'badge.lost', 'blood_moon.defer'].includes(e.type);
    if (!mergedDuplicate && !['speech', 'wolf.chat', 'night.resolution', 'sheriff.order', 'speech.order', 'review', 'game.decided'].includes(e.type)) {
      state.recent.push(e);
    }
  }

  const derived = deriveWarReportAndResources(prefixEvents, {
    perspective: script.perspective === 'player' ? 'player' : 'god',
    playerSeat: script.playerSeat,
    castRoles: script.cast.map((c) => ({
      seat: c.seat,
      role: c.role === 'unknown' ? (state.revealed.get(c.seat) ?? 'unknown') : c.role,
    })),
    publicRoles: script.publicRoles,
    validSeats: script.cast.map((c) => c.seat),
  });
  state.warReport = derived.warReport;
  state.resources = derived.resources;
  state.quotes = derived.quotes;
  return state;
}
