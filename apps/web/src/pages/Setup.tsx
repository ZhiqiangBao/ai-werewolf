import { gameLanguages, gameText, isGameLocale } from '@werewolf/protocol';
import { useI18n } from '../i18n';
import { TimingSettings } from '../components/TimingSettings';
import { useCallback, useEffect, useRef, useState } from 'react';
import { thinkingOptions, defaultThinkingMode, API_PROTOCOLS, API_PROTOCOL_LABELS, type ApiProtocol } from '@werewolf/protocol';
import type {
  Catalog,
  ModelPresetView,
  RoomSetupInput,
  RoomSetupView,
  RuleOptionInfo,
  RuleValue,
  SeatConfigInput,
  SeatConfigView,
  InviteNetworkView,
} from '@werewolf/protocol';
import { api } from '../api';
import { useCatalog, useStream } from '../hooks';
import { HumanStatus } from '../components/HumanPlayers';
import { RuleCard } from '../components/Cards';
import { Avatar } from '../components/Avatar';
import { AvatarStylePicker } from '../components/AvatarStylePicker';
import { applyAvatarStyle, currentAvatarStyle } from '../avatar-style';
import { InviteQr } from '../components/InviteQr';
import { automaticInviteBase, inviteBase, sharedInvite } from '../invites';
import { copyText, link, seatName, seatStyle } from '../util';

function mergeInput(a: RoomSetupInput, b: RoomSetupInput): RoomSetupInput {
  const seats = new Map((a.seats ?? []).map((s) => [s.seat, s]));
  for (const s of b.seats ?? []) {
    const previous = seats.get(s.seat);
    seats.set(s.seat, { ...previous, ...s, ...(s.serverWebTools || previous?.serverWebTools ? { serverWebTools: { ...previous?.serverWebTools, ...s.serverWebTools } } : {}) });
  }
  return {
    ...a,
    ...b,
    ruleValues: a.ruleValues || b.ruleValues ? { ...a.ruleValues, ...b.ruleValues } : undefined,
    seats: seats.size ? [...seats.values()] : undefined,
  };
}

function applyLocal(s: RoomSetupView, input: RoomSetupInput): RoomSetupView {
  return {
    ...s,
    presetId: input.presetId ?? s.presetId,
    avatarStyle: input.avatarStyle ?? s.avatarStyle,
    publicModelLabels: input.publicModelLabels ?? s.publicModelLabels,
    locale: input.locale ?? s.locale,
    timing: input.timing ?? s.timing,
    ruleValues: { ...s.ruleValues, ...input.ruleValues },
    humanTimeoutSec: input.humanTimeoutSec ?? s.humanTimeoutSec,
    aiPacingMs: input.aiPacingMs ?? s.aiPacingMs,
    seats: s.seats.map((seat) => {
      const change = input.seats?.find((x) => x.seat === seat.seat);
      if (!change) return seat;
      const { apiKey: _key, presetId: _preset, serverWebTools, ...rest } = change;
      return { ...seat, ...rest, ...(serverWebTools ? { serverWebTools: { search: seat.serverWebTools?.search ?? true, extractor: seat.serverWebTools?.extractor ?? true, ...serverWebTools } } : {}) };
    }),
  };
}

/** 开局配置：版型、可改规则、模型名单和座位。改动自动保存。 */
export function Setup({ roomId, token, onStarted }: { roomId: string; token: string; onStarted: () => void }) {
  const { t, locale: uiLocale } = useI18n();
  const catalog = useCatalog();
  const [setup, setSetup] = useState<RoomSetupView | null>(null);
  const [models, setModels] = useState<ModelPresetView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'saving' | 'failed'>('saved');
  const saving = useRef(false);
  const [starting, setStarting] = useState(false);
  const queued = useRef<RoomSetupInput>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edits = useRef(0);
  const readRevision = useRef(0);
  const chain = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (setup?.avatarStyle) applyAvatarStyle(setup.avatarStyle);
  }, [setup?.avatarStyle]);
  useEffect(() => {
    if (!setup) return;
    try {
      if (sessionStorage.getItem('werewolf.return-settings-focus') === '1') {
        sessionStorage.removeItem('werewolf.return-settings-focus');
        document.getElementById('setup-settings-link')?.focus();
      }
    } catch { /* Focus restoration is optional when storage is unavailable. */ }
  }, [!!setup]);
  useStream(roomId, token, () => {
    if (saving.current || Object.keys(queued.current).length) return;
    const mark = edits.current, revision = readRevision.current;
    api.getSetup(roomId, token).then((v) => {
      if (mark === edits.current && revision === readRevision.current && !saving.current && !Object.keys(queued.current).length) setSetup(v);
    }, () => {});
  });

  const loadModels = useCallback(() => {
    api.modelPresets().then(setModels, (e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    let active = true;
    const mark = edits.current, revision = readRevision.current;
    api.getSetup(roomId, token).then((value) => {
      if (active && mark === edits.current && revision === readRevision.current && !saving.current && !Object.keys(queued.current).length) setSetup(value);
    }, (e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [roomId, token, uiLocale]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  /** 保存请求串行发送，后发的改动不会被先返回的旧结果覆盖。 */
  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const run = async () => {
      while (Object.keys(queued.current).length) {
        const input = queued.current;
        queued.current = {};
        const mark = edits.current;
        saving.current = true;
        setSaveStatus('saving');
        try {
          const v = await api.putSetup(roomId, token, input);
          readRevision.current += 1;
          if (edits.current === mark && !Object.keys(queued.current).length) {
            setSetup(v);
            setSaveStatus('saved');
          } else setSaveStatus('dirty');
          setError(null);
        } catch (e) {
          queued.current = mergeInput(input, queued.current);
          setSaveStatus('failed');
          setError((e as Error).message);
          throw e;
        } finally {
          saving.current = false;
        }
      }
    };
    chain.current = chain.current.then(run, run);
    return chain.current;
  }, [roomId, token]);

  useEffect(
    () => () => {
      void flush().catch(() => {});
    },
    [flush],
  );

  const patch = (input: RoomSetupInput, delay = 500) => {
    edits.current += 1;
    setSaveStatus('dirty');
    setSetup((s) => (s ? applyLocal(s, input) : s));
    queued.current = mergeInput(queued.current, input);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush().catch(() => {}); }, delay);
  };

  const patchSeat = (seat: number, change: Omit<SeatConfigInput, 'seat'>, delay?: number) =>
    patch({ seats: [{ seat, ...change }] }, delay);

  const changePreset = async (presetId: string) => {
    try {
      await flush();
    } catch {
      edits.current += 1;
      queued.current = mergeInput(queued.current, { presetId });
      setSetup((s) => s ? applyLocal(s, { presetId }) : s);
      return;
    }
    edits.current += 1;
    queued.current = mergeInput(queued.current, { presetId });
    setSetup((s) => s ? applyLocal(s, { presetId }) : s);
    setSaveStatus('dirty');
    try { await flush(); } catch { /* 保留未保存的编辑，等待重试。 */ }
  };

  const start = async () => {
    setStarting(true);
    try {
      await flush();
      await api.start(roomId, token);
      onStarted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  if (!setup || !catalog) {
    return <div className="center-screen muted">{error ?? t('正在加载房间配置…')}</div>;
  }

  const preset = catalog.presets.find((p) => p.id === setup.presetId);
  const errors = setup.validationErrors;
  const saveLabel = t({ saved: '已自动保存', dirty: '有未保存的更改', saving: '保存中…', failed: '保存失败，修改尚未保存' }[saveStatus]);

  return (
    <div className="wrap">
      <header className="page-heading">
        <div><span className="eyebrow">{t('筹备你的圆桌')}</span><h1>{t('准备你的圆桌')}</h1><p>{t('选一个故事，让不同的声音入席。')}</p></div>
        <div className="row"><AvatarStylePicker value={setup.avatarStyle ?? currentAvatarStyle()} onChange={(avatarStyle) => patch({ avatarStyle }, 0)} /><span className="tag gold">{saveLabel}</span></div>
      </header>
      <div className="setup-steps"><span><b>01</b>{t('选择版型')}</span><span><b>02</b>{t('安排座位')}</span><span><b>03</b>{t('开启故事')}</span></div>
      <div className="setup-grid">
        <div className="setup-main">
          <PresetPicker locale={setup.locale} catalog={catalog} value={setup.presetId} onChange={(id) => void changePreset(id)} />
          <div className="panel row"><label htmlFor="game-language">{t('对局语言')}</label><select id="game-language" value={setup.locale ?? 'zh-CN'} onChange={(e) => patch({ locale: e.target.value }, 0)}>{(catalog.languages ?? gameLanguages()).filter((language) => isGameLocale(language.id)).map((language) => <option key={language.id} value={language.id}>{language.label}</option>)}</select><span className="small muted">{t('规则卡、法官通知与模型发言使用此语言，开局后固定。')}</span></div>
          <div className="panel"><label className="row"><input type="checkbox" checked={setup.publicModelLabels === true} onChange={(e) => patch({ publicModelLabels: e.target.checked }, 0)} />{t('公开模型简称')}</label><p className="small muted">{t('开启后，玩家和观众可看到真实 AI 席位的模型简称。')}</p></div>
          <SeatsPanel
            setup={setup}
            catalog={catalog}
            models={models}
            roomId={roomId}
            token={token}
            patchSeat={patchSeat}
            patch={patch}
            flush={flush}
          />
          <details className="panel setup-advanced">
            <summary>{t('规则设置')}<small>{t('按需要调整')}</small></summary>
            <OptionsPanel locale={setup.locale} catalog={catalog} roles={preset?.roles ?? []} values={setup.ruleValues} onChange={(k, v) => patch({ ruleValues: { [k]: v } }, 200)} />
            <p className="small muted">{t('模型库与语音服务在')}<a id="setup-settings-link" href="#/settings" onClick={() => { try { sessionStorage.setItem('werewolf.return-settings-focus', '1'); } catch { /* Navigation still works. */ } }}>{t('首页统一管理')}</a>{t('，本页只为座位选择模型。')}</p>
          </details>
        </div>

        <div className="setup-sidebar">
          <div className="panel">
            <h3>
              {t('开局')}
              <span className="spacer" />
              <span className="tiny dim">{saveLabel}</span>
            </h3>
            <div className="small muted" style={{ marginBottom: 10 }}>
              {preset ? `${gameText(setup.locale, preset.name)} · ${t('{0} 人', preset.playerCount)}` : setup.presetId} · {t('身份在开局时随机发放')}
            </div>
            {errors.length > 0 && (
              <div className="error-box small" style={{ marginBottom: 10 }}>
                {errors.map((e) => (
                  <div key={e}>{e}</div>
                ))}
              </div>
            )}
            {error && (
              <div className="error-box small" style={{ marginBottom: 10 }}>
                {error}
              </div>
            )}
            {saveStatus === 'failed' && <button className="btn sm" onClick={() => void flush().catch(() => {})}>{t('重试保存')}</button>}
            <button className="btn primary lg" style={{ width: '100%' }} disabled={!!errors.length || starting} onClick={start}>
              {starting ? t('正在开局…') : t('开始游戏')}
            </button>
          </div>
          <LinksPanel roomId={roomId} setup={setup} />
          <HumanStatus participants={setup.participants} seats={setup.seats} />
          <RuleCard text={setup.ruleCardPreview} locale={setup.locale} />
        </div>
      </div>
    </div>
  );
}

function PresetPicker({ catalog, value, onChange, locale }: { catalog: Catalog; value: string; onChange: (id: string) => void; locale?: string }) {
  const { t } = useI18n();
  const roleName = (id: string) => catalog.roles.find((r) => r.id === id)?.name ? gameText(locale, catalog.roles.find((r) => r.id === id)!.name) : id;
  return (
    <div className="panel">
      <h3>{t('版型')}</h3>
      <div className="preset-cards">
        {catalog.presets.map((p) => {
          const counts = new Map<string, number>();
          for (const r of p.roles) counts.set(r, (counts.get(r) ?? 0) + 1);
          return (
            <button key={p.id} className={`preset-card ${p.id === value ? 'on' : ''}`} onClick={() => p.id !== value && onChange(p.id)}>
              <div className="row" style={{ gap: 6 }}>
                <b>{gameText(locale, p.name)}</b>
                {p.tag && <span className="tag gold">{gameText(locale, p.tag)}</span>}
                <span className="spacer" />
                <span className="small muted">{t('{0} 人', p.playerCount)}</span>
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {gameText(locale, p.description)}
              </div>
              <div className="roles">
                {[...counts].map(([id, n]) => (
                  <span key={id} className="tag">
                    {roleName(id)}
                    {n > 1 ? ` ×${n}` : ''}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OptionInput({ o, value, onChange, locale }: { o: RuleOptionInfo; value: RuleValue; onChange: (v: RuleValue) => void; locale?: string }) {
  if (o.type === 'boolean') {
    return (
      <div className="seg">
        <button className={value === true ? 'on' : ''} onClick={() => onChange(true)}>
          {gameText(locale, '是')}
        </button>
        <button className={value === false ? 'on' : ''} onClick={() => onChange(false)}>
          {gameText(locale, '否')}
        </button>
      </div>
    );
  }
  if (o.type === 'choice') {
    return (
      <select value={String(value)} onChange={(e) => onChange(o.choices!.find((c) => String(c.value) === e.target.value)!.value)}>
        {o.choices!.map((c) => (
          <option key={String(c.value)} value={String(c.value)}>
            {gameText(locale, c.label)}
          </option>
        ))}
      </select>
    );
  }
  return <input type="number" value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />;
}

function OptionsPanel({
  locale,
  catalog,
  roles,
  values,
  onChange,
}: {
  catalog: Catalog;
  locale?: string;
  roles: string[];
  values: Record<string, RuleValue>;
  onChange: (key: string, v: RuleValue) => void;
}) {
  const { t } = useI18n();
  const shown = catalog.options.filter((o) => o.editable && (!o.owner || roles.includes(o.owner)) && values[o.key] !== undefined);
  const groups = [...new Set(shown.map((o) => o.group))];
  return (
    <div className="panel">
      <h3>
        {t('规则选项')}
        <span className="tiny dim" style={{ fontWeight: 400 }}>
          {t('只列出本版型可以调整的项，其余规则见右侧规则卡')}
        </span>
      </h3>
      {groups.map((g) => (
        <div key={g} style={{ marginBottom: 14 }}>
          <div className="small" style={{ color: 'var(--accent)', marginBottom: 8 }}>
            {gameText(locale, g)}
          </div>
          <div className="options-grid">
            {shown
              .filter((o) => o.group === g)
              .map((o) => (
                <div key={o.key} className="option">
                  <span className="label">{gameText(locale, o.label)}</span>
                  <OptionInput locale={locale} o={o} value={values[o.key]} onChange={(v) => onChange(o.key, v)} />
                  {o.hint && <span className="hint">{gameText(locale, o.hint)}</span>}
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function choiceFor(models: ModelPresetView[]) {
  return (id: string): Omit<SeatConfigInput, 'seat'> | null => {
    if (id === 'mock') return { adapter: 'mock', modelId: null };
    const preset = models.find((m) => m.id === id);
    if (!preset || (preset.lifecycle && preset.lifecycle !== 'active')) return null;
    return {
      adapter: 'openai_compatible',
      presetId: preset.id,
      modelId: preset.id,
      model: preset.model,
      baseUrl: preset.baseUrl,
      apiProtocol: preset.apiProtocol ?? 'responses',
    };
  };
}

function keepThinking(seat: SeatConfigView, next: Omit<SeatConfigInput, 'seat'>): Omit<SeatConfigInput, 'seat'> {
  const baseUrl = next.baseUrl ?? seat.baseUrl;
  const model = next.model ?? seat.model;
  const protocol = next.apiProtocol ?? seat.apiProtocol ?? 'responses';
  const preferred = defaultThinkingMode(baseUrl, model, protocol);
  const mode = seat.thinkingMode ?? preferred;
  const supported = thinkingOptions(baseUrl, model, protocol).some((o) => o.value === mode && o.supported);
  return { ...next, thinkingMode: supported ? mode : preferred };
}

interface SeatsPanelProps {
  setup: RoomSetupView;
  catalog: Catalog;
  models: ModelPresetView[];
  roomId: string;
  token: string;
  patchSeat: (seat: number, change: Omit<SeatConfigInput, 'seat'>, delay?: number) => void;
  patch: (input: RoomSetupInput, delay?: number) => void;
  flush: () => Promise<void>;
}

function SeatsPanel({ setup, catalog, models, roomId, token, patchSeat, patch, flush }: SeatsPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const choice = choiceFor(models);
  const ai = setup.seats.filter((s) => s.controller === 'ai');
  const applyAll = (id: string) => {
    const picked = choice(id);
    if (!picked) return;
    patch({ seats: ai.map((s) => ({ seat: s.seat, ...keepThinking(s, picked) })) }, 0);
  };
  return (
    <div className="panel">
      <h3>
        {t('座位')}
        <span className="tiny dim" style={{ fontWeight: 400 }}>
          {t('{0} 个 AI，{1} 个真人', ai.length, setup.seats.length - ai.length)}
        </span>
        <span className="spacer" />
        <select className="seat-model" style={{ maxWidth: 280 }} value="" onChange={(e) => applyAll(e.target.value)}>
          <option value="">{t('全部 AI 座位改成…')}</option>
          <option value="mock">{t('模拟玩家')}</option>
          <LibraryModelOptions models={models} />
        </select>
      </h3>
      <TimingSettings value={setup.timing} onChange={(timing) => patch({ timing }, 200)} />
      <div className="seat-table">
        {setup.seats.map((s) => (
          <SeatRow
            key={s.seat}
            s={s}
            locale={setup.locale}
            seatToken={setup.tokens.seats.find((t) => t.seat === s.seat)!.token}
            catalog={catalog}
            models={models}
            open={open === s.seat}
            onToggle={() => setOpen(open === s.seat ? null : s.seat)}
            patchSeat={patchSeat}
            roomId={roomId}
            token={token}
            flush={flush}
          />
        ))}
      </div>
    </div>
  );
}

function selectedId(s: SeatConfigView, models: ModelPresetView[]): string {
  if (s.adapter !== 'openai_compatible') return 'mock';
  if (s.modelId) return s.modelId;
  return models.find((m) => m.model === s.model && m.baseUrl === s.baseUrl && (m.apiProtocol ?? 'responses') === (s.apiProtocol ?? 'responses'))?.id ?? (s.model ? 'custom' : 'mock');
}

function LibraryModelOptions({ models }: { models: ModelPresetView[] }) {
  const { t } = useI18n();
  const groups = new Map<string, ModelPresetView[]>();
  for (const model of models) {
    const label = model.baseUrl;
    groups.set(label, [...(groups.get(label) ?? []), model]);
  }
  return <>{[...groups].map(([label, entries]) => <optgroup key={label} label={label}>
    {entries.map((model) => <option key={model.id} value={model.id} disabled={!!model.lifecycle && model.lifecycle !== 'active'}>
      {model.model}{model.lifecycle && model.lifecycle !== 'active' ? t(' · 不可选') : ''}
    </option>)}
  </optgroup>)}</>;
}

function ModelOptions({ models }: { models: ModelPresetView[] }) {
  const { t } = useI18n();
  return (
    <>
      <option value="mock">{t('模拟玩家')}</option>
      <LibraryModelOptions models={models} />
    </>
  );
}

/** 消费协议声明的模板和值，不解析中文说明正文。 */
function thinkingText(option: ReturnType<typeof thinkingOptions>[number], t: (source: string, ...values: unknown[]) => string): string {
  return t(option.hintKey, ...(option.hintValues ?? []).map((value) => typeof value === 'string' ? t(value) : value));
}

function SeatRow({
  locale,
  s,
  seatToken,
  catalog,
  models,
  open,
  onToggle,
  patchSeat,
  roomId,
  token,
  flush,
}: {
  locale?: string;
  s: SeatConfigView;
  seatToken: string;
  catalog: Catalog;
  models: ModelPresetView[];
  open: boolean;
  onToggle: () => void;
  patchSeat: SeatsPanelProps['patchSeat'];
  roomId: string;
  token: string;
  flush: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const real = s.adapter === 'openai_compatible';
  const providerTemperature = s.apiProtocol === 'anthropic_messages' || (s.apiProtocol === 'responses' && /^(?:gpt-[56]|o[134])(?:[.-]|$)/i.test(s.model));
  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      await flush();
      const r = await api.testSeat(roomId, token, s.seat);
      setTest({ ok: r.ok, message: `${r.message}${r.latencyMs ? `（${r.latencyMs} ms）` : ''}` });
    } catch (e) {
      setTest({ ok: false, message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };
  const value = selectedId(s, models);
  const pick = (id: string) => {
    const next = choiceFor(models)(id);
    if (next) patchSeat(s.seat, keepThinking(s, next), 0);
  };
  const thinking = thinkingOptions(s.baseUrl, s.model, s.apiProtocol);
  const thinkingHint = thinking.find((o) => o.value === (s.thinkingMode ?? 'default'));
  const webTools = s.serverWebTools ?? { search: true, extractor: true };
  const webSupport = s.serverWebToolSupport ?? { search: 'unknown' as const, extractor: 'unknown' as const };
  const nativeTools = real && s.toolMode === 'tools';
  const supportText = (state: 'supported' | 'unsupported' | 'unknown') => state === 'supported' ? t('当前模型支持') : state === 'unsupported' ? t('当前协议或模型不支持') : t('当前网关能力未知');
  return (
    <div className="seat-row">
      <div className="seat-no" style={seatStyle(s.seat)}>
        <Avatar seat={s.seat} size={34} /><b>{s.seat}</b>
      </div>
      <input
        type="text"
        value={s.name === seatName(s.seat) ? '' : s.name}
        maxLength={12}
        placeholder={t('留空恢复人物默认昵称')}
        aria-label={t('{0}号的昵称', s.seat)}
        title={t('自定义昵称，可在开局前修改；留空恢复当前人物默认昵称')}
        onChange={(e) => patchSeat(s.seat, { name: e.target.value })}
      />
      <div className="seg">
        <button className={s.controller === 'ai' ? 'on' : ''} onClick={() => patchSeat(s.seat, { controller: 'ai' }, 0)}>
          AI
        </button>
        <button className={s.controller === 'human' ? 'on' : ''} onClick={() => patchSeat(s.seat, { controller: 'human' }, 0)}>
          {t('真人')}
        </button>
      </div>
      {s.controller === 'ai' ? (
        <select className="seat-model" value={value} onChange={(e) => pick(e.target.value)}>
          {value === 'custom' && <option value="custom">{s.model || t('未选择')}</option>}
          {s.modelId && !models.some((m) => m.id === s.modelId) && <option value={s.modelId} disabled>{s.model || s.modelId} · {t('模型不存在')}</option>}
          <ModelOptions models={models} />
        </select>
      ) : (
        <a className="btn sm" href={link('seat', roomId, seatToken)} target="_blank" rel="noreferrer">{t('进入真人座位')}</a>
      )}
      {s.controller === 'ai' ? (
        <button className="btn sm" disabled={testing} onClick={() => void runTest()}>
          {testing ? t('测通中…') : t('测通')}
        </button>
      ) : (
        <span />
      )}
      {s.controller === 'ai' ? (
        <button className="btn sm" onClick={onToggle}>
          {open ? t('收起') : t('设置')}
        </button>
      ) : (
        <span />
      )}
      {test && (
        <div className="small" style={{ gridColumn: '1 / -1', color: test.ok ? 'var(--good)' : 'var(--wolf-ink)' }}>
          {test.message}
        </div>
      )}
      {open && s.controller === 'ai' && (
        <div className="seat-detail">
          {real && (
            <>
              <label className="field">
                {t('接口协议')}
                <select value={s.apiProtocol ?? 'responses'} onChange={(e) => patchSeat(s.seat, keepThinking(s, { apiProtocol: e.target.value as ApiProtocol, modelId: null }), 0)}>
                  {API_PROTOCOLS.map((p) => <option key={p} value={p}>{API_PROTOCOL_LABELS[p]}</option>)}
                </select>
              </label>
              <label className="field">
                {t('baseURL')}
                <input type="text" value={s.baseUrl} onChange={(e) => patchSeat(s.seat, { baseUrl: e.target.value, modelId: null })} />
              </label>
              <label className="field">
                {t('模型名')}
                <input type="text" value={s.model} onChange={(e) => patchSeat(s.seat, keepThinking(s, { model: e.target.value, modelId: null }))} />
              </label>
              {s.apiProtocol && s.apiProtocol !== 'chat_completions' && <label className="field" title={t('按供应商定义计数，部分接口把思考也计入上限。')}>
                {t('输出 token 上限')}
                <input type="number" min={1024} max={128000} step={1024} value={s.maxOutputTokens ?? 32768} onChange={(e) => patchSeat(s.seat, { maxOutputTokens: Number(e.target.value) })} />
              </label>}
              <label className="field">
                {t('温度')}
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={s.temperature}
                  disabled={providerTemperature}
                  title={providerTemperature ? t('当前协议配置使用供应商默认温度。') : undefined}
                  onChange={(e) => patchSeat(s.seat, { temperature: Number(e.target.value) })}
                />
              </label>
              <label className="field">
                {t('输出方式')}
                <select value={s.toolMode} onChange={(e) => patchSeat(s.seat, { toolMode: e.target.value as SeatConfigView['toolMode'] }, 0)}>
                  <option value="tools">{t('工具调用（推荐）')}</option>
                  <option value="json">{t('JSON 文本（模型不支持工具时）')}</option>
                </select>
              </label>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <span>{t('服务端网页工具')}</span>
                <div className="seg" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                  <label title={supportText(webSupport.search)}>
                    <input type="checkbox" checked={webTools.search} disabled={!nativeTools || webSupport.search === 'unsupported'} onChange={(e) => patchSeat(s.seat, { serverWebTools: { ...webTools, search: e.target.checked } }, 0)} />
                    {t('联网搜索')}
                  </label>
                  <label title={supportText(webSupport.extractor)}>
                    <input type="checkbox" checked={webTools.extractor} disabled={!nativeTools || !webTools.search || webSupport.extractor === 'unsupported'} onChange={(e) => patchSeat(s.seat, { serverWebTools: { ...webTools, extractor: e.target.checked } }, 0)} />
                    {t('网页提取')}
                  </label>
                </div>
                <span className="tiny dim">{nativeTools ? `${t('搜索')}：${supportText(webSupport.search)}；${t('提取')}：${supportText(webSupport.extractor)}` : t('需要原生工具调用模式')}</span>
              </div>
              <label className="field">
                {t('技能与旁听超时（秒）')}
                <input type="number" min={90} max={300} value={s.timeoutSec} onChange={(e) => patchSeat(s.seat, { timeoutSec: Number(e.target.value) })} />
              </label>
              <div className="field thinking-field">
                <span id={`thinking-label-${s.seat}`}>{t('思考强度')}</span>
                <div className="seg thinking-levels" role="group" aria-labelledby={`thinking-label-${s.seat}`}>
                  {thinking.filter((o) => o.supported || (o.value !== 'xhigh' && o.value !== 'max')).map((o) => (
                    <button key={o.value} type="button" className={(s.thinkingMode ?? 'default') === o.value ? 'on' : ''}
                      aria-pressed={(s.thinkingMode ?? 'default') === o.value} disabled={!o.supported} title={thinkingText(o, t)}
                      onClick={() => patchSeat(s.seat, { thinkingMode: o.value }, 0)}>
                      {t(o.label)}
                    </button>
                  ))}
                </div>
                <span className="tiny dim">{thinkingHint ? thinkingText(thinkingHint, t) : null}</span>
              </div>
              <span className="tiny dim" style={{ gridColumn: '1 / -1' }}>{t('发言限时 180 秒，投票限时 90 秒。思考越深入通常等待越久，仍须在行动时限内完成。')}</span>
            </>
          )}
          <label className="field">
            {t('扮演风格')}
            <select value={s.style} onChange={(e) => patchSeat(s.seat, { style: e.target.value }, 0)}>
              {catalog.styles.map((st) => (
                <option key={st.id} value={st.id} title={gameText(locale, st.text)}>
                  {gameText(locale, st.name)}
                </option>
              ))}
            </select>
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            {t('人设补充（可选，只影响说话风格）')}
            <input type="text" value={s.persona} maxLength={300} onChange={(e) => patchSeat(s.seat, { persona: e.target.value })} />
          </label>
          {!real && <span className="tiny dim" style={{ gridColumn: '1 / -1' }}>{t('模拟玩家不联网。选了名单里的模型之后，用这一行的「测通」检查。')}</span>}
        </div>
      )}
    </div>
  );
}

function LinksPanel({ roomId, setup }: { roomId: string; setup: RoomSetupView }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [network, setNetwork] = useState<InviteNetworkView | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [loadingNetwork, setLoadingNetwork] = useState(true);
  const [networkRevision, setNetworkRevision] = useState(0);
  const [addressChoice, setAddressChoice] = useState('auto');
  const [customAddress, setCustomAddress] = useState('');
  useEffect(() => {
    let disposed = false;
    setNetwork(null); setNetworkError(null); setLoadingNetwork(true);
    api.inviteNetwork(roomId, setup.tokens.host).then((value) => {
      if (!disposed) { setNetwork(value); setLoadingNetwork(false); }
    }, (e: Error) => {
      if (!disposed) { setNetworkError(e.message); setLoadingNetwork(false); }
    });
    return () => { disposed = true; };
  }, [roomId, setup.tokens.host, networkRevision]);
  const automatic = automaticInviteBase(location.href, network);
  let shareBase: string | null = null, addressError: string | null = null;
  try {
    if (addressChoice === 'manual') shareBase = inviteBase(customAddress);
    else if (addressChoice === 'auto') shareBase = automatic;
    else if (network?.addresses.some((a) => a.origin === addressChoice)) shareBase = inviteBase(`${addressChoice}${location.pathname}`);
    else addressError = t('该地址已不在当前网卡列表中，请重新选择分享地址。');
  } catch (e) { addressError = (e as Error).message; }
  const copy = async (key: string, url: string) => {
    if (await copyText(url)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    }
  };
  const humans = setup.seats.filter((s) => s.controller === 'human');
  const rows = [
    { key: 'host', label: t('房主'), url: link('host', roomId, setup.tokens.host) },
    { key: 'watch', label: t('观战'), url: shareBase ? sharedInvite(shareBase, 'watch', roomId, setup.tokens.spectator) : null },
    ...setup.tokens.seats.map((seatToken) => ({
      key: `seat${seatToken.seat}`,
      label: `${t('{0}号', seatToken.seat)}${humans.some((h) => h.seat === seatToken.seat) ? t('（真人）') : ''}`,
      url: shareBase ? sharedInvite(shareBase, 'seat', roomId, seatToken.token) : null,
    })),
  ];
  const selected = rows.find((r) => r.key === qr && r.key !== 'host');
  return (
    <details className="panel" open={humans.length > 0}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t('邀请链接')}</summary>
      <div className="small muted" style={{ margin: '8px 0' }}>
        {t('链接里带有凭证，等同于身份，只发给对应的人。房主链接能看到全部身份。')}
      </div>
      <div className="note-box" style={{ marginBottom: 12 }}>
        <label className="field">
          {t('分享地址')}
          <select aria-label={t('分享地址')} value={addressChoice} onChange={(e) => setAddressChoice(e.target.value)}>
            <option value="auto">{t('自动选择')}{automatic ? `（${new URL(automatic).host}）` : ''}</option>
            {(network?.addresses ?? []).map((a) => <option key={a.origin} value={a.origin}>{a.label}</option>)}
            <option value="manual">{t('手动填写网址')}</option>
          </select>
        </label>
        {addressChoice === 'manual' && <label className="field" style={{ marginTop: 8 }}>
          {t('其他设备可访问的网址')}
          <input type="url" aria-label={t('其他设备可访问的网址')} placeholder="http://192.168.1.23:5173/" value={customAddress} onChange={(e) => setCustomAddress(e.target.value)} />
        </label>}
        <div className="small muted" style={{ marginTop: 8 }}>{t('其他设备与服务器连接同一 Wi-Fi 或局域网，扫描对应席位或观战二维码即可进入。多网卡时可切换地址，也可填写反向代理的网址。')}</div>
        {shareBase && <div className="small" style={{ marginTop: 8 }}>{t('邀请使用：')}<code>{shareBase}</code></div>}
        {addressError && <div className="small error-box" role="alert">{addressError}</div>}
        {!shareBase && !addressError && <div className="small error-box" role="alert">
          {loadingNetwork ? t('正在查找局域网分享地址…') : network?.loopbackOnly
            ? t('服务当前仅在本机监听。请使用默认启动方式重启，或将 HOST 设置为 0.0.0.0 后重启，才能通过局域网加入。经反向代理访问时可手动填写其网址。')
            : networkError ? t('无法读取局域网地址：{0}。请刷新地址；服务版本较旧时需先重启更新。也可手动填写其他设备可访问的网址。', networkError)
              : t('没有找到可分享的网络地址。请检查网络连接并刷新地址，或手动填写其他设备可访问的网址。')}
        </div>}
        <button className="btn sm" style={{ marginTop: 8 }} disabled={loadingNetwork} onClick={() => setNetworkRevision((v) => v + 1)}>{t('刷新地址')}</button>
      </div>
      <div className="links">
        {rows.map((r) => (
          <div key={r.key} className="link-row">
            <span style={{ width: 82, flexShrink: 0 }}>{r.label}</span>
            <code>{r.url ?? t('尚无可分享地址')}</code>
            <button className="btn sm" disabled={!r.url} onClick={() => { if (r.url) void copy(r.key, r.url); }}>
              {copied === r.key ? t('已复制') : t('复制')}
            </button>
            {r.key !== 'host' && <button className="btn sm" disabled={!r.url} aria-label={t('显示{0}邀请二维码', r.label)} onClick={() => setQr((value) => value === r.key ? null : r.key)}>{t('二维码')}</button>}
          </div>
        ))}
      </div>
      {selected?.url && <InviteQr label={selected.label} url={selected.url} onClose={() => setQr(null)} />}
    </details>
  );
}

export { LinksPanel };
