import { expect, it } from 'vitest';
import { portraitModelLabel, portraitVisibleRole, verticalVoteRows } from '../../../scripts/video/vertical-scene';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const fixtureCases: [string, string, number?][] = [
  ['binds avatar themes, limits art references and preserves publication choices', 'video-avatar-check.ts'],
  ['renders checked edited videos and rejects tampering', 'video-edited-check.ts', 120000],
  ['repairs English speech using its source language for decimal word timestamps', 'video-repair-locale-check.ts'],
  ['renders a reviewed portrait and rejects invalid selections', 'video-vertical-check.ts', 120000],
  ['job CLI validates exactly like legacy flags', 'video-compile-job-check.ts', 60000],
];
for (const [name, fixture, timeout] of fixtureCases) {
  it(name, () => {
    execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--test', fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url))], { stdio: 'pipe', ...(timeout === undefined ? {} : { timeout }) });
  }, timeout);
}

it('keeps unavailable individual vote weights and unauthorized model labels hidden', () => {
  const lines = verticalVoteRows({ sheriff: 2, rows: [{ target: 4, weight: 2.5, voters: [1, 2] }] }, 'zh-CN');
  expect(lines[0]).toContain('2.5'); expect(lines[0]).toContain('1, 2★');
  expect(lines[0]).not.toContain('null'); expect(lines[0]).not.toContain('(1)');
  const weighted = verticalVoteRows({ sheriff: 2, ballots: [{ voter: 2, weight: 1.5 }], rows: [{ target: 4, weight: 2.5, voters: [1, 2] }] }, 'zh-CN');
  expect(weighted[0]).toContain('2★(1.5)');
  const player = { modelLabel: 'gpt-6.2-astra' };
  expect(portraitModelLabel({ perspective: 'player', publicModelLabels: false }, player)).toBeNull();
  expect(portraitModelLabel({ perspective: 'player', publicModelLabels: true }, player)).toBe('gpt-6.2-astra');
  expect(portraitModelLabel({ perspective: 'god' }, { modelLabel: 'https://secret.example' })).toBeNull();
});

it('shows a role only when present in this view or already revealed', () => {
  const player = { seat: 12, role: 'unknown' };
  expect(portraitVisibleRole(player, new Map())).toBeUndefined();
  expect(portraitVisibleRole(player, new Map([[12, 'unknown']]))).toBeUndefined();
  expect(portraitVisibleRole(player, new Map([[12, 'hunter']]))).toBe('hunter');
  expect(portraitVisibleRole({ seat: 7, role: 'villager' }, new Map())).toBe('villager');
});
