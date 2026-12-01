import { useId, useRef, useState } from 'react';
import { gameText, type PresetInfo } from '@werewolf/protocol';
import { useI18n } from '../i18n';
import { Pagination, paginate } from './Pagination';

interface PresetDirectoryProps {
  presets: PresetInfo[];
  locale?: string;
  selected?: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
}

export function PresetDirectory({ presets, locale, selected, disabled, onSelect }: PresetDirectoryProps) {
  const { t } = useI18n();
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const visible = paginate(presets, page, 4);
  if (!presets.length) return null;

  function select(id: string) {
    setExpanded(false);
    setPage(1);
    trigger.current?.focus();
    if (id !== selected) onSelect(id);
  }

  return <div className="preset-directory">
    <button type="button" ref={trigger} className="list-disclosure" aria-expanded={expanded} aria-controls={listId}
      onClick={() => { setExpanded(!expanded); setPage(1); }}>
      <span>{expanded ? t('收起版型列表') : selected ? t('切换版型') : t('更多版型')}</span>
      <span className="disclosure-count">{t('{0} 种', presets.length)}</span>
      <span className="disclosure-arrow" aria-hidden="true" />
    </button>
    <div id={listId} hidden={!expanded}>
      {expanded && <>
        <div className="preset-options">
          {visible.items.map(preset => <button type="button" key={preset.id} disabled={disabled}
            className="preset-option" aria-current={preset.id === selected || undefined} onClick={() => select(preset.id)}>
            <span className="preset-option-title"><b>{gameText(locale, preset.name)}</b><span>{t('{0} 人', preset.playerCount)}</span></span>
            {selected && <span className="muted small">{gameText(locale, preset.description)}</span>}
          </button>)}
        </div>
        <Pagination label={t('版型')} page={visible.page} pageCount={visible.pageCount} onChange={setPage} />
      </>}
    </div>
  </div>;
}
