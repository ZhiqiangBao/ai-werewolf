import { exposeAction, simulationTools, type GameEvent, type Seat, type ToolCall, type ToolSpec } from '@werewolf/protocol';
import * as engine from '../src/index';
import type { BuildRulesOptions } from '../src/rules';

export const DEAL12 = [
  'werewolf', 'werewolf', 'werewolf', 'werewolf',
  'seer', 'witch', 'hunter', 'guard',
  'villager', 'villager', 'villager', 'villager',
];
export const DEAL9 = ['werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'hunter', 'villager', 'villager', 'villager'];

export interface GameOptions extends Omit<BuildRulesOptions, 'roles' | 'allowFixed'> {
  preset?: string;
  deal?: string[];
  values?: Record<string, unknown>;
  seed?: string;
}

export interface NightPlan {
  actions?: Record<string, Record<string, unknown>>;
  guard?: Seat | null;
  kill?: Seat | null;
  inspect?: Seat;
  save?: boolean;
  poison?: Seat | null;
}

export class TestGame {
  state: engine.GameState;
  events: GameEvent[] = [];
  actions: engine.ActionRecord[] = [];
  readonly options: { id: string; rules: ReturnType<typeof engine.buildRules>; seed: string; deal?: string[] };

  constructor({ deal, values, seed = 'seed-1', preset = deal?.length === 9 ? 'classic9' : 'standard12', ...versions }: GameOptions = {}) {
    // 未传入时沿用 engine.buildRules 的新局默认版本。版本 1 和版本 2 必须显式指定。
    const rules = engine.buildRules(preset, values ?? {}, { ...versions, toolsetVersion: versions.toolsetVersion ?? 1, electionVersion: versions.electionVersion ?? 2, allowFixed: true, roles: deal });
    this.options = { id: 'test', rules, seed, ...(deal ? { deal } : {}) };
    const r = engine.createGame(this.options);
    this.state = r.state;
    this.events.push(...r.events);
  }

  get pending() {
    return this.state.pending;
  }

  waiting(): Seat[] {
    return engine.waitingSeats(this.state);
  }

  toolsOf(seat: Seat): ToolSpec[] {
    return this.state.pending?.tools[seat] ?? [];
  }

  hasTool(name: string): boolean {
    return this.waiting().some((seat) => this.toolsOf(seat).some((tool) => tool.name === name));
  }

  private play(input: engine.ActionRecord): engine.RuleError | undefined {
    const r = engine.submit(this.state, input);
    this.actions.push(input);
    if (input.auto && r.error) throw new Error(`托管失败：${r.error.reason}`);
    this.state = r.state;
    this.events.push(...r.events);
    return r.error;
  }

  act(seat: Seat, tool: string, args: Record<string, unknown> = {}): engine.RuleError | undefined {
    return this.play({ seat, call: { tool, args } });
  }

  ok(seat: Seat, tool: string, args: Record<string, unknown> = {}): this {
    const e = this.act(seat, tool, args);
    if (e) throw new Error(`${seat}号 ${tool} 被拒绝：${e.code} ${e.reason}`);
    return this;
  }

  auto(seat: Seat): void {
    this.play({ seat, call: { tool: '', args: {} }, auto: true });
  }

  /** 用托管行动（或自定义策略）推进，直到条件满足。 */
  until(pred: (g: TestGame) => boolean, policy?: (seat: Seat, tools: ToolSpec[]) => ToolCall | undefined, max = 3000): this {
    for (let i = 0; i < max; i++) {
      if (pred(this)) return this;
      if (this.state.result) throw new Error('对局已经结束，条件仍未满足');
      const seat = this.waiting()[0];
      if (seat === undefined) throw new Error('没有待行动座位');
      const call = policy?.(seat, this.toolsOf(seat));
      if (call) this.ok(seat, call.tool, call.args);
      else this.auto(seat);
    }
    throw new Error('推进超过上限');
  }

  untilTool(name: string): this {
    return this.until((g) => g.hasTool(name));
  }

  /** 按计划完成整个夜晚。 */
  night(plan: NightPlan = {}): this {
    const n = this.state.day;
    return this.until(g => g.state.phase !== 'night' || g.state.day !== n || !g.pending || !!g.state.result, (_, menu) => {
      const tools = simulationTools(menu);
      const saveTarget = tools.find(t => t.name === 'witch_act')?.params.find(p => p.name === 'saveTarget');
      const save = saveTarget?.kind === 'seat' ? { saveTarget: plan.save ? saveTarget.options[0] : null } : { save: !!plan.save };
      const actions: Record<string, Record<string, unknown>> = {
        guard_protect: { target: plan.guard ?? null }, wolf_discuss: { content: '商量一下' }, wolf_kill: { target: plan.kill ?? null },
        witch_act: { ...save, poisonTarget: plan.poison ?? null },
        ...(plan.inspect === undefined ? {} : { seer_inspect: { target: plan.inspect } }), ...plan.actions,
      };
      const tool = tools.find(t => Object.hasOwn(actions, t.name))?.name;
      return tool ? exposeAction({ tool, args: actions[tool] }, menu) : undefined;
    });
  }

  /** 所有存活玩家不上警。 */
  noElection(): void {
    if (!this.hasTool('sheriff_signup')) return;
    for (const s of this.waiting()) this.ok(s, 'sheriff_signup', { run: false });
  }

  /** 把当前白天推进到放逐投票。 */
  toVote(): this {
    return this.untilTool('vote');
  }

  vote(map: Record<number, Seat | null> | ((voter: Seat) => Seat | null)): this {
    if (!this.hasTool('vote')) throw new Error('当前不是投票');
    for (const s of this.waiting()) {
      const target = typeof map === 'function' ? map(s) : map[s] ?? null;
      const call = exposeAction({ tool: 'vote', args: { target } }, this.toolsOf(s));
      this.ok(s, call.tool, call.args);
    }
    return this;
  }

  /** 推进到下一夜开始（或对局结束）。 */
  toNight(): this {
    const day = this.state.day;
    return this.until((g) => !!g.state.result || (g.state.phase === 'night' && g.state.day > day));
  }

  publicTexts(): string[] {
    return this.events.filter((e) => e.audience === 'public').map((e) => e.text);
  }

  view(seat: Seat) {
    return engine.projectSeat(this.state, this.events, seat);
  }

  spectator() {
    return engine.projectSpectator(this.state, this.events);
  }

  alive(): Seat[] {
    return this.state.players.filter((p) => p.alive).map((p) => p.seat);
  }

  /** 测试布置：直接让某些座位出局（不产生事件）。 */
  removeSeats(...seats: Seat[]): void {
    for (const s of seats) this.state.players[s - 1].alive = false;
  }
}

export function lastPublic(g: TestGame, type: string): GameEvent | undefined {
  return [...g.events].reverse().find((e) => e.type === type && e.audience === 'public');
}
