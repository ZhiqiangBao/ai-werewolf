import { describe, expect, it } from 'vitest';
import { captionsFromWords, sourceCaptionWords } from '../../../scripts/video/timeline';
import { wrapEnglishCaption } from '../../../scripts/video/english-captions';
import { printedCaptionWords } from '../../../scripts/video/printed-caption-words';
import { spokenText } from '../../../scripts/video/project';
import type { AudioMeta } from '../../../scripts/video/qwen';

function meta(text: string, labels: string[]): AudioMeta {
  return { text, cacheKey: '', model: '', voice: '', bytes: 0, sentences: [{ index: 0, text, words: labels.map((part, i) => ({ text: part, begin_time: i * 300, end_time: i * 300 + 250 })) }] };
}
describe('English semantic captions', () => {
  it('retains original spelling and punctuation while using complete words and source times', () => {
    const text = 'Player 5 believes the werewolf is hiding, but the other players should listen carefully.';
    const labels = ['play','er',' five',' believes',' the',' were','wolf',' is',' hiding',', but',' the',' other',' players',' should',' listen',' carefully'];
    const source = meta(text, labels), words = sourceCaptionWords(source, 'en');
    const captions = captionsFromWords(source, 10, 'en-US');
    expect(captions.map(c => c.text).join('')).toBe(text);
    expect(captions.length).toBeGreaterThan(0);
    for (const c of captions) {
      expect(words.some(w => Math.abs(c.start - Math.max(0, w.begin_time / 1000 - .06)) < 1e-8)).toBe(true);
      expect(words.some(w => Math.abs(c.end - (w.end_time / 1000 + .12)) < 1e-8) || captions.some(other => other.start === c.end)).toBe(true);
      expect(c.text.trim()).not.toMatch(/\b(?:Player|the|should)$/i);
      expect(c.text.trim()).not.toMatch(/^(?:5|wolf)\b/i);
    }
  });
  it('keeps short emphasis and avoids an isolated final word', () => {
    const text = 'No! I think the player is telling the truth and we should listen to her.';
    const source = meta(text, ['No',' I',' think',' the',' player',' is',' telling',' the',' truth',' and',' we',' should',' listen',' to',' her']);
    const cues = captionsFromWords(source, 10, 'en');
    expect(cues.map(c => c.text).join('')).toBe(text);
    expect(cues.at(-1)!.text.trim().split(/\s+/).length).toBeGreaterThan(1);
  });
  it('keeps negation attached to its object after a short sentence', () => {
    const text = 'My suspect is Player 4. Not for the claim, but for the pattern. I cannot ignore the evidence.';
    const labels = ['My', ' suspect', ' is', ' Player', ' four', ' Not', ' for', ' the', ' claim', ' but', ' for', ' the', ' pattern', ' I', ' cannot', ' ignore', ' the', ' evidence'];
    const cues = captionsFromWords(meta(text, labels), 10, 'en');
    expect(cues.map(c => c.text).join('')).toBe(text);
    for (const cue of cues) expect(cue.text.trim()).not.toMatch(/\b(?:not|the|is|for|cannot)$/i);
    expect(cues.some(c => /Not for the claim/.test(c.text))).toBe(true);
  });
  it('separates sentences and protects full role phrases and dependent clauses', () => {
    const text = 'I suspect Player 4. Not for the claim. He asked whether a real Seer or Witch would remain silent. That is fine, because he said nothing.';
    const labels = ['I',' suspect',' Player',' four',' Not',' for',' the',' claim',' He',' asked',' whether',' a',' real',' Seer',' or',' Witch',' would',' remain',' silent',' That',' is',' fine',' because',' he',' said',' nothing'];
    const cues = captionsFromWords(meta(text, labels), 12, 'en');
    expect(cues.map(c => c.text).join('')).toBe(text);
    expect(cues.map(c => c.text.trim())).toEqual(['I suspect Player 4.', 'Not for the claim.', 'He asked whether a real Seer or Witch would remain silent.', 'That is fine, because he said nothing.']);
  });
  it('wraps at a word boundary without changing capitalization or content', () => {
    const text = 'Player 5 believes the other player is telling the truth.';
    const wrapped = wrapEnglishCaption(text);
    expect(wrapped).toContain('\n');
    expect(wrapped.replace('\n', ' ')).toBe(text);
    expect(wrapped).not.toMatch(/\bPlayer\n5\b/);
  });
  it('retains strict mismatch and ordering checks', () => {
    expect(() => captionsFromWords(meta('The player speaks.', ['the', ' wolf', ' speaks']), 3, 'en')).toThrow();
    const invalid = meta('The player speaks.', ['the', ' player', ' speaks']);
    invalid.sentences[0].words[1].begin_time = -1;
    expect(() => captionsFromWords(invalid, 3, 'en')).toThrow();
  });
});


describe('printed captions aligned to real speech boundaries', () => {
  it('restores Chinese numbers while merging all real word boundaries inside each number', () => {
    const printed = '12号投给3号。';
    const spoken = spokenText(printed, 'zh-CN');
    const words = sourceCaptionWords(meta(spoken, ['十', '二', '号', '投', '给', '三', '号']), 'zh-CN');
    const restored = printedCaptionWords(words, printed, 'zh-CN');
    expect(restored.map((word) => word.text).join('')).toBe(printed);
    expect(restored[0]).toMatchObject({ text: '12', begin_time: words[0].begin_time, end_time: words[1].end_time });
    for (const word of restored) {
      expect(words.some((source) => source.begin_time === word.begin_time)).toBe(true);
      expect(words.some((source) => source.end_time === word.end_time)).toBe(true);
    }
  });
  it('does not cut 20 where the first spoken digit happens to share a prefix', () => {
    const words = [{ text: '二', begin_time: 0, end_time: 70 }, { text: '十', begin_time: 100, end_time: 190 }, { text: '号', begin_time: 230, end_time: 300 }];
    expect(printedCaptionWords(words, '20号', 'zh-CN')).toEqual([{ text: '20', begin_time: 0, end_time: 190 }, { text: '号', begin_time: 230, end_time: 300 }]);
  });
  it('keeps Chinese brackets, arrow, punctuation and numeric spans exactly', () => {
    const printed = '【12号】→3号！';
    const spoken = spokenText(printed, 'zh-CN');
    const words = sourceCaptionWords(meta(spoken, ['十', '二', '号', '投', '给', '三', '号']), 'zh-CN');
    const restored = printedCaptionWords(words, printed, 'zh-CN');
    expect(restored.map((word) => word.text).join('')).toBe(printed);
    expect(restored[0].begin_time).toBe(words[0].begin_time);
    expect(restored.at(-1)!.end_time).toBe(words.at(-1)!.end_time);
    expect(restored[0].text).toBe('【12');
    expect(restored[0].end_time).toBe(words[1].end_time);
  });
  it('restores English possessives and arrows from the opt-in spoken form', () => {
    const printed = "Player 21's claim → 4.";
    const spoken = spokenText(printed, 'en', true);
    const words = sourceCaptionWords(meta(spoken, ['Player', ' twenty', ' one', 's', ' claim', ' to', ' four']), 'en');
    const restored = printedCaptionWords(words, printed, 'en');
    expect(restored.map((word) => word.text).join('')).toBe(printed);
    expect(restored.some((word) => word.text.includes("21's") && word.begin_time === words[1].begin_time && word.end_time >= words[3].end_time)).toBe(true);
    expect(restored.every((word) => words.some((w) => w.begin_time === word.begin_time) && words.some((w) => w.end_time === word.end_time))).toBe(true);
  });
  it('preserves Japanese and extended graphemes without altering the source', () => {
    const printed = '12番「賛成」、次は5番。';
    const words = sourceCaptionWords(meta(printed, ['十二', '番', '賛', '成', '次', 'は', '五', '番']), 'ja');
    const restored = printedCaptionWords(words, printed, 'ja');
    expect(restored.map((word) => word.text).join('')).toBe(printed);
    expect(printedCaptionWords([{ text: 'e\u0301 👩‍👩‍👧', begin_time: 0, end_time: 100 }], 'e\u0301 👩‍👩‍👧', 'en')[0].text).toBe('e\u0301 👩‍👩‍👧');
  });
  it('rejects mismatched reading, missing timing and reordered boundaries', () => {
    const words = [{ text: '十二号', begin_time: 0, end_time: 100 }];
    expect(() => printedCaptionWords(words, '13号', 'zh-CN')).toThrow();
    expect(() => printedCaptionWords([], '1号', 'zh-CN')).toThrow();
    expect(() => printedCaptionWords([{ text: '十', begin_time: 100, end_time: 200 }, { text: '二号', begin_time: 50, end_time: 150 }], '12号', 'zh-CN')).toThrow();
  });
});
