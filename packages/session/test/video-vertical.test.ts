import { expect, it } from 'vitest';
import { portraitModelLabel, verticalVoteRows } from '../../../scripts/video/vertical-scene';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
it('renders a reviewed portrait and rejects invalid selections', () => {
  execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--test', fileURLToPath(new URL('./fixtures/video-vertical-check.ts', import.meta.url))], { stdio: 'pipe', timeout: 120000 });
}, 120000);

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
