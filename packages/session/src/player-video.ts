import { authorizedSeatModelLabel, buildVideoScript, type GodProjection, type RoomBrief, type Seat } from '@werewolf/protocol';
import { projectSeat } from '@werewolf/engine';
import type { RoomRecord } from './store';

/** Export only the selected seat's historical audience; end-of-game review is omniscient. */
export function buildPlayerVideo(record: RoomRecord, roomId: string, seat: Seat, options?: { version?: 1 | 2 }) {
  if (!record.state || record.status !== 'ended') throw Error('玩家视频仅支持已结束的对局');
  if (!Number.isInteger(seat) || !record.state.players.some((p) => p.seat === seat)) throw Error('无效的玩家座位');
  const version: 1 | 2 = options?.version === 1 ? 1 : 2;
  const projection = projectSeat(record.state, record.events, seat);
  const me = projection.me!;
  const events = projection.events.filter((e) => e.type !== 'review').map((e, i) => ({ ...e, seq: i + 1 }));
  // Build the existing script from a deliberately reduced projection, never from projectGod.
  const reduced = { ...projection, viewer: { kind: 'god' }, events,
    god: { seed: '', pending: null, roles: projection.seats.map((s) => ({ seat: s.seat,
      role: s.seat === seat ? me.role : 'unknown', roleName: s.seat === seat ? me.roleName : '身份未知',
      factionName: s.seat === seat ? me.factionName : '', alive: s.alive })) } } as unknown as GodProjection;
  const publicModelLabels = version === 2 && record.publicModelLabels === true;
  const room: RoomBrief = {
    roomId,
    viewer: 'host',
    status: record.status,
    paused: record.paused,
    publicModelLabels,
    presetName: projection.presetName,
    seats: record.seats.map((s) => {
      const modelLabel = publicModelLabels
        ? authorizedSeatModelLabel({ controller: s.controller, adapter: s.adapter, model: s.model }, true)
        : null;
      return {
        seat: s.seat,
        name: s.name,
        controller: s.controller,
        ...(modelLabel ? { modelLabel } : {}),
      };
    }),
  };
  const script = buildVideoScript(reduced, room, { version });
  return { ...script, perspective: 'player' as const, playerSeat: seat, ...(record.uiLocale ? { uiLocale: record.uiLocale } : {}), publicRoles: [...record.state.rules.roles],
    events: script.events.map((event) => ({ ...event, audience: event.audience === 'public' ? 'public' as const : [seat] })) };
}
