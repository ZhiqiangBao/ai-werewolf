import { gameText, type GameEvent, type GodSeatInfo, type Projection, type SeatInfo } from '@werewolf/protocol';

export interface VisibleIdentity {
  role?: string;
  name?: string;
  tone?: 'wolf' | 'villager';
  source?: 'self' | 'god' | 'teammate' | 'inspection' | 'autopsy' | 'public';
}

/** Relationships come only from the selected player's authorized projection. */
export function seatRelationships(p: Pick<Projection, 'viewer' | 'me'>, seat: number, locale?: string): string[] {
  if (p.viewer.kind !== 'seat' || p.me?.seat !== p.viewer.seat) return [];
  return (p.me.knownRelationships ?? []).flatMap((relationship) => {
    if (relationship.kind === 'lover' && relationship.partner === seat) {
      return [gameText(locale, relationship.isThirdParty ? '你的恋人（第三方阵营）' : '你的恋人（非第三方阵营）')];
    }
    if (relationship.kind === 'admirer' && relationship.target === seat) return [gameText(locale, '你的暗恋对象')];
    if (relationship.kind === 'cupid' && (relationship.firstSeat === seat || relationship.secondSeat === seat)) {
      const partner = relationship.firstSeat === seat ? relationship.secondSeat : relationship.firstSeat;
      return [gameText(locale, relationship.isThirdParty ? '与{0}号是情侣（第三方阵营）' : '与{0}号是情侣（非第三方阵营）', partner)];
    }
    return [];
  });
}

/** Alignment-only knowledge is not a revealed role and cannot create a role badge. */
export function concreteIdentity(identity: VisibleIdentity | null | undefined): (VisibleIdentity & { role: string; name: string }) | null {
  if (!identity?.role || identity.role === 'unknown' || !identity.name?.trim()) return null;
  return identity as VisibleIdentity & { role: string; name: string };
}

/** Only authority-scoped knowledge can reveal another seat; never read its actual hidden role. */
export function seatIdentity(p: Pick<Projection, 'viewer' | 'me' | 'events'> & { locale?: string }, seat: SeatInfo, roles?: GodSeatInfo[], locale = p.locale): VisibleIdentity {
  if (p.viewer.kind === 'god') {
    const identity = roles?.find((r) => r.seat === seat.seat);
    return identity ? { role: identity.role, name: identity.roleName, source: 'god' } : {};
  }
  if (p.viewer.kind === 'seat' && p.me?.seat === p.viewer.seat && p.me.seat === seat.seat) return { role: p.me.role, name: p.me.roleName, source: 'self' };
  const announced = p.events.some((e) => e.audience === 'public' && (
    ((e.type === 'wolf_king.shot' || e.type === 'wolf_king.shot_missed') && e.payload.shooter === seat.seat && seat.revealedRole === 'wolf_king') ||
    (e.type === 'wolf_king.decline' && e.payload.seat === seat.seat && seat.revealedRole === 'wolf_king') ||
    ((e.type === 'hunter.shot' || e.type === 'hunter.shot_missed') && e.payload.shooter === seat.seat && seat.revealedRole === 'hunter') ||
    (e.type === 'hunter.decline' && e.payload.seat === seat.seat && seat.revealedRole === 'hunter') ||
    (e.type === 'explode' && e.payload.seat === seat.seat) ||
    (e.type === 'white_wolf_king.take' && e.payload.actor === seat.seat && seat.revealedRole === 'white_wolf_king') ||
    (e.type === 'wolf_beauty.charm' && e.payload.actor === seat.seat && seat.revealedRole === 'wolf_beauty') ||
    (e.type === 'knight.duel' && e.payload.actor === seat.seat && seat.revealedRole === 'knight') ||
    (e.type === 'blood_moon.defer' && e.payload.seat === seat.seat && seat.revealedRole === 'blood_moon_apostle') ||
    (e.type === 'vote.result' && e.payload.kind === 'exile' && e.payload.outcome === 'deferred' && e.payload.seat === seat.seat && e.payload.role === seat.revealedRole) ||
    (e.type === 'dawn' && Array.isArray(e.payload.revealedRoles) && e.payload.revealedRoles.some((r) => r && r.seat === seat.seat && r.role === seat.revealedRole)) ||
    ((e.type === 'exile' || (e.type === 'vote.result' && e.payload.kind === 'exile' && e.payload.outcome === 'exile')) && e.payload.seat === seat.seat && typeof e.payload.role === 'string' && e.payload.role === seat.revealedRole) ||
    (e.type === 'idiot.flip' && e.payload.seat === seat.seat && seat.revealedRole === 'idiot') ||
    (e.type === 'review' && Array.isArray(e.payload.roles) && e.payload.roles.some((r) => r && r.seat === seat.seat && r.role === seat.revealedRole))
  ));
  if (announced && seat.revealedRole && seat.revealedRoleName) return { role: seat.revealedRole, name: seat.revealedRoleName, source: 'public' };
  const known = p.viewer.kind === 'seat' && p.me?.seat === p.viewer.seat
    ? p.me.knownIdentities?.findLast((k) => k.seat === seat.seat) : undefined;
  if (known?.kind === 'role') return { role: known.role, name: known.roleName, source: known.source };
  const duel = p.events.findLast((e) => e.audience === 'public' &&
    (e.type === 'knight.duel.wolf' || e.type === 'knight.duel.good') && e.payload.target === seat.seat);
  if (duel) {
    const wolf = duel.type === 'knight.duel.wolf';
    return { name: gameText(locale, wolf ? '狼人' : '好人'), tone: wolf ? 'wolf' : 'villager', source: 'public' };
  }
  if (p.viewer.kind !== 'seat' || p.me?.seat !== p.viewer.seat) return {};
  if (known?.kind === 'alignment') return { name: gameText(locale, known.alignment === 'wolf' ? '狼人' : '好人'), tone: known.alignment === 'wolf' ? 'wolf' : 'villager', source: known.source };
  // Compatibility with a running older server: use only its already-private knowledge.
  if (p.me.teammates?.includes(seat.seat)) return { name: gameText(locale, '狼人'), tone: 'wolf', source: 'teammate' };
  const mine = p.me.seat;
  if (p.me.role === 'seer') {
    const check = p.events.findLast((e) => e.type === 'seer.result' && Array.isArray(e.audience) && e.audience.includes(mine) && e.payload.target === seat.seat);
    if (check?.payload.result === 'good' || check?.payload.result === 'wolf') {
      return { name: gameText(locale, check.payload.result === 'wolf' ? '狼人' : '好人'), tone: check.payload.result === 'wolf' ? 'wolf' : 'villager', source: 'inspection' };
    }
  }
  return {};
}

/** Angles follow the actual tabletop ellipse; larger gaps at the sides fit portrait cards. */
export function seatPosition(index: number, count: number): { cos: number; sin: number; mobileX: number; mobileY: number } {
  const desktop = [-80, -55, -22, 22, 55, 80, 100, 125, 158, 202, 235, 260];
  const phone = [-74, -36, -12, 12, 36, 74, 106, 144, 168, 192, 216, 254];
  // Equal arc lengths on the ten-seat desktop ellipse (vertical radius = 57% of horizontal).
  const desktopTen = [-75.5, -43.6, 0, 43.6, 75.5, 104.5, 136.4, 180, 223.6, 255.5];
  const degrees = count === 12 ? desktop[index] : count === 10 ? desktopTen[index] : -90 + 360 * (index + .5) / Math.max(1, count);
  const mobileNine = [-74, -32, 10, 50, 90, 130, 170, 212, 254];
  const mobileTen = [-73, -33, 0, 32, 72, 108, 148, 180, 213, 253];
  const mobileDegrees = count === 12 ? phone[index] : count === 10 ? mobileTen[index] : count === 9 ? mobileNine[index] : -70 + 360 * index / Math.max(1, count);
  const mobileRadius = count === 10 ? 39 : count === 9 || count === 12 ? 40 : 42;
  const angle = degrees * Math.PI / 180, mobile = mobileDegrees * Math.PI / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle), mobileX: 50 + mobileRadius * Math.cos(mobile), mobileY: 50 + (count === 12 ? 41 : 40) * Math.sin(mobile) };
}

export interface PublicElection {
  phase: 'idle' | 'running' | 'postponed' | 'closed';
  candidates: Set<number>;
  withdrawn: Set<number>;
}

const seatNumbers = (value: unknown): number[] => Array.isArray(value) ? value.filter((s): s is number => Number.isInteger(s) && s > 0) : [];

/** Only announced events may drive shared seat badges, including in the host view. */
export function publicElection(events: GameEvent[]): PublicElection {
  const state: PublicElection = { phase: 'idle', candidates: new Set(), withdrawn: new Set() };
  for (const e of events) {
    if (e.audience !== 'public') continue;
    if (e.type === 'sheriff.start') {
      state.phase = 'running'; state.candidates.clear(); state.withdrawn.clear();
    } else if (e.type === 'sheriff.signup' || e.type === 'sheriff.resume') {
      state.phase = 'running'; state.candidates = new Set(seatNumbers(e.payload.candidates));
      if (e.type === 'sheriff.resume') {
        state.withdrawn = new Set(Array.isArray(e.payload.withdrawn) ? e.payload.withdrawn as number[] : []);
      }
    } else if (e.type === 'sheriff.withdraw' && Number.isInteger(e.payload.seat)) {
      state.withdrawn.add(e.payload.seat as number);
    } else if (e.type === 'sheriff.postponed') state.phase = 'postponed';
    else if (['sheriff.elected', 'sheriff.none', 'sheriff.lost', 'game.end'].includes(e.type)) state.phase = 'closed';
    else if (e.type === 'vote.result' && e.payload.kind === 'sheriff') {
      if (e.payload.outcome === 'elected' || e.payload.outcome === 'lost') state.phase = 'closed';
      else if (e.payload.outcome === 'pk') state.candidates = new Set(seatNumbers(e.payload.seats));
    }
  }
  return state;
}

/** An active public actor may be handling the badge or choosing the speaking order. */
export function publicActivity(p: Pick<Projection, 'status' | 'phase' | 'stage'> & { locale?: string }, seat: SeatInfo): 'speech' | 'action' | null {
  if (!seat.active || p.status === 'ended' || p.phase === 'night') return null;
  const speechStages = ['发言', '竞选发言', 'PK发言', '竞选PK发言', '遗言'].map((label) =>
    gameText(p.locale, '{0}{1}中', gameText(p.locale, '{0}号', seat.seat), gameText(p.locale, label)));
  return speechStages.includes(p.stage) || /(?:发言|遗言)中$/.test(p.stage) ? 'speech' : 'action';
}
