import type { VoiceControl, VoiceProfile, Word } from './tts-types';

const emotion = 'sad|amazed|deep and loud shouting|trembling|angry|excited|sarcastic|curious|like dracula|bored|tired|scornful|shouting|asmr|panicked|mischievously|empathetic|whispers|reluctantly|crying|serious|very slowly|very fast';
const paralinguistic = 'gasp|sighing|clears throat|giggles|laughing|cough|snorts';
const squareTag = new RegExp(`^\\[(?:${emotion}|${paralinguistic})\\]$`);
const xmlEntity = /&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g;
function decodeXml(text: string) {
  const remainder = text.replace(xmlEntity, '');
  if (remainder.includes('&') || remainder.includes('<') || remainder.includes('>')) throw Error('Invalid SSML text or entity');
  return text.replace(xmlEntity, entity => {
    const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
    if (named[entity]) return named[entity];
    const hex = entity.startsWith('&#x');
    const value = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    if (!Number.isInteger(value) || value < 1 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) throw Error('Invalid SSML character reference');
    return String.fromCodePoint(value);
  });
}

/** Return the exact inserted control tokens, never the words to be spoken. */
export function extractVoiceControls(control: VoiceControl): string[] {
  return parseVoiceControl(control).tokens;
}
function parseVoiceControl(control: VoiceControl) {
  if (!control || typeof control.ttsText !== 'string' || !control.ttsText || typeof control.enableSsml !== 'boolean' || Object.keys(control).some(k => k !== 'ttsText' && k !== 'enableSsml')) throw Error('Invalid voice control');
  const tokens: string[] = [], stack: { name: string; start: number; attrs: Record<string, string> }[] = []; let text = '', roots = 0;
  const pieces = control.enableSsml ? control.ttsText.match(/<[^>]*>|[^<]+/g) ?? [] : [control.ttsText];
  if (pieces.join('') !== control.ttsText) throw Error('Invalid SSML');
  for (const piece of pieces) {
    if (control.enableSsml && piece.startsWith('<')) {
      const close = /^<\/(speak|phoneme|say-as)>$/.exec(piece);
      if (close) {
        const element = stack.pop();
        if (element?.name !== close[1]) throw Error('Unbalanced SSML');
        const content = text.slice(element.start);
        if (element.name === 'phoneme') {
          const phones = element.attrs.ph.split(' ');
          if (element.attrs.alphabet === 'py') {
            if (!/^\p{Script=Han}+$/u.test(content) || phones.length !== [...content].length || phones.some(p => !/^[a-züv]+[1-5]$/i.test(p))) throw Error('Invalid SSML pinyin');
          } else {
            const cmu = 'AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH'.split(' ');
            if (!content.trim() || phones.some(p => !cmu.includes(p.replace(/[012]$/, '')))) throw Error('Invalid SSML CMU phonemes');
          }
        }
        if (element.name === 'say-as' && (!/^\d{1,20}$/.test(content))) throw Error('Invalid SSML numeric text');
        tokens.push(piece); continue;
      }
      const open = /^<(speak|break|phoneme|say-as)((?:\s+[a-zA-Z-]+="[^"<>]*")*)\s*(\/?)>$/.exec(piece);
      if (!open) throw Error('Unsupported or invalid SSML tag');
      const [, tag, rawAttrs, selfClosing] = open;
      const attrs = [...rawAttrs.matchAll(/\s+([a-zA-Z-]+)="([^"<>]*)"/g)];
      const allowed: Record<string, string[]> = { speak: ['rate', 'pitch', 'volume'], break: ['time'], phoneme: ['alphabet', 'ph'], 'say-as': ['interpret-as'] };
      if (attrs.some(a => !allowed[tag].includes(a[1]) || !a[2] || a[2].includes('&')) || new Set(attrs.map(a => a[1])).size !== attrs.length) throw Error('Invalid SSML attributes');
      const values = Object.fromEntries(attrs.map(a => [a[1], a[2]]));
      if (tag === 'speak') { if (stack.length || roots++) throw Error('SSML requires one speak root'); }
      else if (stack.length !== 1 || stack[0].name !== 'speak') throw Error('Invalid nested SSML tag');
      if ((tag === 'break') !== Boolean(selfClosing) || (tag === 'phoneme' && !['alphabet', 'ph'].every(k => attrs.some(a => a[1] === k))) || (tag === 'say-as' && !attrs.some(a => a[1] === 'interpret-as'))) throw Error('Invalid SSML structure');
      if (tag === 'speak' && attrs.some(a => !/^\d+(?:\.\d+)?$/.test(a[2]) || Number(a[2]) < (a[1] === 'volume' ? 0 : .5) || Number(a[2]) > (a[1] === 'volume' ? 100 : 2))) throw Error('Invalid SSML speak value');
      if (tag === 'break') {
        const time = values.time === undefined ? undefined : /^(\d+(?:\.\d+)?)(ms|s)$/.exec(values.time);
        if (values.time !== undefined && (!time || Number(time[1]) < (time[2] === 'ms' ? 50 : 1) || Number(time[1]) > (time[2] === 'ms' ? 10000 : 10))) throw Error('Invalid SSML break time');
      }
      if (tag === 'phoneme' && !['py', 'cmu'].includes(values.alphabet)) throw Error('Unsupported SSML phoneme alphabet');
      if (tag === 'say-as' && !['cardinal', 'digits'].includes(values['interpret-as'])) throw Error('Unsupported SSML say-as type');
      tokens.push(piece); if (!selfClosing) stack.push({ name: tag, start: text.length, attrs: values });
      continue;
    }
    if (control.enableSsml && !stack.length && piece) throw Error('SSML text outside speak root');
    const decoded = control.enableSsml ? decodeXml(piece) : piece;
    let at = 0;
    for (const match of decoded.matchAll(/\[[^\]\[]+\]/g)) {
      text += decoded.slice(at, match.index);
      if (squareTag.test(match[0])) {
        if (control.enableSsml && stack.at(-1)?.name !== 'speak') throw Error('Voice control inside SSML pronunciation tag');
        tokens.push(match[0]);
      } else text += match[0];
      at = match.index! + match[0].length;
    }
    text += decoded.slice(at);
  }
  if (control.enableSsml && (roots !== 1 || stack.length)) throw Error('Unbalanced SSML');
  if (!tokens.length) throw Error('Voice control contains no supported tag');
  return { text, tokens };
}

const multi31 = 'longanhuan longanlingxin longanfengyue xunanchuan'.split(' ').map(x => x + '_v3.1');
const zh31 = 'yuxiaoyun qiaoxiaojiao xiaxiaochen anmingyuan wenhuaiqing anxiaolan xieshurou baiqinglan xuyuyuan anruorou wenhuaizhi xiaoxingzhi guyunshu huozhuoshi yeqinghe yunhuanhuan xuxiaoqiao baianran xuyanchu yezhiqing andi anyuqing linxiaoling longfeifei longjing longqiang longyan longxiaobai longyue longcheng longlaotie longshao longshu longze longhao longjin longnan longshuo longtian longxiaocheng longke'.split(' ').map(x => x + '_v3.1');
const en31 = 'Emily Luna Eric Luca Abby Annie Ava Beth Betty Cally Cindy Donna Andy Brian David'.split(' ').map(x => x + '_v3.1');
const v30plus = ['longanlingxin', 'longanlufeng'];
const v30flash = ['longanfengyue', 'longanyuanfei', 'longanlingxi', 'longanxiaoxin', ...'longanhuan longjielidou longpaopao longhuohuo longchuanshu'.split(' ').map(x => x + '_v3.6')];

/** Validate only annotated requests; existing unannotated caches and providers remain compatible. */
export function validateVoiceControl(text: string, control: VoiceControl, model: string, profile: VoiceProfile) {
  const parsed = parseVoiceControl(control);
  if (parsed.text !== text) throw Error('Voice control must preserve the spoken text exactly');
  if (parsed.tokens.some(token => text.includes(token))) throw Error('Voice control is ambiguous with literal spoken text');
  if (!/^qwen-audio-3\.[01]-tts-(?:plus|flash)$/.test(model)) throw Error('Voice controls require a supported Qwen Audio TTS model');
  const lang = new Intl.Locale(profile.locale ?? 'zh-CN').language, voice = profile.voice;
  const custom = voice.startsWith(model + '-');
  let languages: string[] = [], ssml = true;
  if (custom) {
    const kind = voice.startsWith(model + '-vd-') ? 'design' : voice.startsWith(model + '-vc-') ? 'clone' : profile.voiceKind;
    if (!kind) throw Error('Specify voiceKind as clone or design for the custom voice');
    if (profile.voiceKind && profile.voiceKind !== kind) throw Error('Custom voice kind conflicts with its ID');
    languages = kind === 'clone' ? ['zh', 'en', 'ja'] : ['zh', 'en']; ssml = kind === 'clone';
  } else if (model === 'qwen-audio-3.1-tts-plus' && multi31.includes(voice)) {
    // The archived Plus table does not state per-voice language coverage. Retain
    // only its Chinese samples and the two explicitly tested English/Japanese pairs.
    languages = ['zh', ...(voice === 'longanlingxin_v3.1' ? ['en'] : []), ...(voice === 'xunanchuan_v3.1' ? ['ja'] : [])];
  }
  else if (model === 'qwen-audio-3.1-tts-flash') {
    if (multi31.includes(voice)) languages = ['zh', 'ja'];
    else if (zh31.includes(voice)) languages = ['zh'];
    else if (voice === 'loongbella_v3.1') languages = ['zh', 'en'];
    else if (en31.includes(voice)) languages = ['en'];
  } else if (model === 'qwen-audio-3.0-tts-plus' && v30plus.includes(voice)) languages = ['zh', 'en'];
  else if (model === 'qwen-audio-3.0-tts-flash' && v30flash.includes(voice)) languages = ['zh', 'en'];
  if (!languages.includes(lang)) throw Error(`Voice ${voice} is not confirmed for ${model} and ${lang}`);
  if (control.enableSsml && !ssml) throw Error('SSML is unavailable for this voice');
  if (control.enableSsml && parsed.tokens.some(token => token.startsWith('<phoneme') && !token.includes(`alphabet="${lang === 'zh' ? 'py' : lang === 'en' ? 'cmu' : ''}"`))) throw Error('SSML phoneme alphabet is incompatible with the spoken language');
  if (control.enableSsml && parsed.tokens.some(token => token.startsWith('<say-as')) && !['zh', 'en'].includes(lang)) throw Error('SSML say-as is not confirmed for the spoken language');
  if (profile.languageHints?.length && profile.languageHints[0] !== lang) throw Error('Voice control language differs from language hints');
  return parsed;
}

/** Filter only submitted markup, even when it shares or crosses provider word tokens. */
export function filterVoiceControlWords(words: Word[], control?: VoiceControl): Word[] {
  if (!control) return words;
  const tokens = [...new Set(extractVoiceControls(control))].sort((a, b) => b.length - a.length);
  const joined = words.map(w => w.text).join(''), removed = new Uint8Array(joined.length);
  for (let i = 0; i < joined.length;) {
    const token = tokens.find(item => joined.startsWith(item, i));
    if (token) { removed.fill(1, i, i + token.length); i += token.length; } else i++;
  }
  let offset = 0;
  return words.flatMap(word => {
    const start = offset; offset += word.text.length;
    const text = [...word.text].reduce((result, char) => { const keep = !removed[start + result.index]; result.index += char.length; if (keep) result.text += char; return result; }, { index: 0, text: '' }).text;
    return text ? [{ ...word, text }] : [];
  });
}
