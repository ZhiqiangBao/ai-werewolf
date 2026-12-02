import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { escapeAssText, formatAssDocument, groupCjkCaptionsFromWords, wrapCaptionLines } from '../../../scripts/video/captions';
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
  it.each([['12号投给3号。', '12'], ['【12号】→3号！', '【12']])('reprints %s on its original word boundaries', (printed, firstToken) => {
    const words = sourceCaptionWords(meta(spokenText(printed, 'zh-CN'), ['十', '二', '号', '投', '给', '三', '号']), 'zh-CN');
    const restored = printedCaptionWords(words, printed, 'zh-CN');
    expect(restored.map(word => word.text).join('')).toBe(printed);
    expect(restored[0]).toMatchObject({ text: firstToken, begin_time: words[0].begin_time, end_time: words[1].end_time });
    expect(restored.at(-1)!.end_time).toBe(words.at(-1)!.end_time);
    for (const word of restored) {
      expect(words.some(source => source.begin_time === word.begin_time)).toBe(true);
      expect(words.some(source => source.end_time === word.end_time)).toBe(true);
    }
  });
  it('does not cut 20 where the first spoken digit happens to share a prefix', () => {
    const words = [{ text: '二', begin_time: 0, end_time: 70 }, { text: '十', begin_time: 100, end_time: 190 }, { text: '号', begin_time: 230, end_time: 300 }];
    expect(printedCaptionWords(words, '20号', 'zh-CN')).toEqual([{ text: '20', begin_time: 0, end_time: 190 }, { text: '号', begin_time: 230, end_time: 300 }]);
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


it('同一语义断点保护印刷字幕、词时与画面换行', () => {
  for (const [locale, text, protectedText] of [
    ['zh-CN', '昨夜出局：5号（预言家）。', '5号（预言家）'],
    ['zh-CN', '投票结果：4号4票（2号、6号、7号、8号）。', '4号4票（2号、6号、7号、8号）'],
    ['ja', '5番は「占い師です」と答えた。', '「占い師です」'],
  ]) {
    const words = [...text].map((char, i) => ({ text: char, begin_time: 250 * i, end_time: 250 * i + 200 }));
    const cues = groupCjkCaptionsFromWords(words, text.length / 4, { maxChars: 8, locale });
    expect(cues.some(c => c.text.includes(protectedText))).toBe(true);
    const { lines, fontSize } = wrapCaptionLines(text, 500, 54, locale);
    expect(lines.join('')).toBe(text);
    if (text.includes('4票')) {
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('投票结果：4号4票');
      expect(lines[1]).toBe('（2号、6号、7号、8号）。');
      expect(fontSize).toBeGreaterThanOrEqual(38);
    } else expect(lines.some(part => part.includes(protectedText))).toBe(true);
  }
});
describe('ASS literal text', () => {
  it('keeps both legacy formats byte-compatible and confines literal escaping to the new layout', () => {
    const text = 'A{\\fs10}B \\N C\\\\D {x}';
    const cue = { text, start: 0, end: 1 };
    for (const format of ['horizontal', 'vertical'] as const) {
      const options = { format, layout: 'legacy' as const, locale: 'en' };
      expect(formatAssDocument([cue], options)).toBe(formatAssDocument([{ ...cue, text: escapeAssText(text) }], options));
      const ass = formatAssDocument([cue], { format, layout: 'war-report', locale: 'en' });
      expect(ass).toContain('A\\{{}\\\u2060fs10}B \\\u2060N C\\\u2060\\\u2060D \\{{}x}');
      expect(ass).not.toContain('＼');
    }
  });

  it('renders literals, rejects injected tags, and preserves wrapping and highlights in real libass frames', () => {
    const dir = mkdtempSync(join(tmpdir(), 'werewolf-ass-literals-'));
    const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
    const renderFrames = (name: string, ass: string, dimensions = '1920x1080') => {
      writeFileSync(join(dir, name + '.ass'), ass, 'utf8');
      const output = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${dimensions}:r=30:d=0.2`, '-vf', `subtitles=${name}.ass`, '-f', 'framemd5', '-'], { cwd: dir, encoding: 'utf8', timeout: 30000, windowsHide: true });
      const hashes = output.split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => line.split(',').at(-1)!.trim());
      expect(hashes).toHaveLength(6);
      return hashes;
    };
    try {
      const text = 'A{\\fs10}B \\N C\\\\D {x}';
      const cue = { text, start: 0, end: 1 }, options = { layout: 'war-report' as const, locale: 'en', validSeats: [] };
      const actual = formatAssDocument([cue], options);
      const template = formatAssDocument([{ ...cue, text: 'PLACEHOLDER' }], options);
      // Manually encoded reference uses libass's brace escapes, independently of the formatter.
      const reference = template.replace('PLACEHOLDER', 'A\\{\\\u2060fs10\\}B \\\u2060N C\\\u2060\\\u2060D \\{x\\}');
      const injected = template.replace('PLACEHOLDER', text);
      const actualFrames = renderFrames('actual', actual);
      expect(new Set(actualFrames).size).toBe(1);
      expect(actualFrames).toEqual(renderFrames('reference', reference));
      expect(actualFrames).not.toEqual(renderFrames('unsafe', injected));
      const verticalOptions = { ...options, format: 'vertical' as const };
      const vertical = formatAssDocument([cue], verticalOptions);
      const verticalTemplate = formatAssDocument([{ ...cue, text: 'PLACEHOLDER' }], verticalOptions);
      const verticalReference = verticalTemplate.replace('PLACEHOLDER', 'A\\{\\\u2060fs10\\}B \\\u2060N C\\\u2060\\\u2060D \\{x\\}');
      expect(renderFrames('vertical', vertical, '1080x1920')).toEqual(renderFrames('vertical-reference', verticalReference, '1080x1920'));

      const long = { text: 'Player 4 says the Seer and Witch should explain the evidence before we vote on the next speaker.', start: 0, end: 1 };
      const highlighted = formatAssDocument([long], { ...options, validSeats: [4], fontSize: 64 });
      const plain = formatAssDocument([long], { ...options, validSeats: [], fontSize: 64 });
      expect(highlighted).toContain('\\N');
      expect(highlighted).toContain('{\\c&H78C5E9&}');
      expect(highlighted).toContain('{\\c&HFFE89A&}');
      const highlightFrames = renderFrames('highlight', highlighted);
      expect(highlightFrames).not.toEqual(renderFrames('plain', plain));
      expect(highlightFrames).not.toEqual(renderFrames('unwrapped', highlighted.replace('\\N', ' ')));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30000);
});
