import { describe, expect, it } from 'vitest';
import { deathCauses, DEATH_GLYPHS, portraitDeathMarks } from '../src/death-glyphs';
import { deathLabel, deathShortLabel } from '../src/death-presentation';
import { ROLE_RELIC_GLYPHS } from '../src/role-relics';

describe('seat presentation', () => {
  it('has distinct glyphs for all fifteen extended roles', () => {
    const glyphs = Object.values(ROLE_RELIC_GLYPHS);
    expect(glyphs).toHaveLength(15);
    expect(new Set(glyphs.map(({ layers }) => layers[0].path)).size).toBe(15);
  });
  it('covers engine night causes without disclosing them to ordinary viewers', () => {
    const causes = ['wolf', 'poison', 'guard_and_save', 'merchant_backfire', 'dream_repeat', 'dream_link', 'hunt', 'hunt_backfire', 'wolf_witch', 'pure_white'];
    for (const cause of causes) {
      const [shown] = deathCauses('night', [cause], true);
      expect(shown).not.toBe('other');
      expect(DEATH_GLYPHS[shown].layers.length).toBeGreaterThan(0);
      expect(deathCauses('night', [cause], false)).toEqual(['night']);
      for (const locale of ['zh-CN', 'en', 'ja']) {
        expect(deathLabel([shown], locale)).not.toContain('death.');
        expect(deathShortLabel(shown, locale)).not.toContain('death.');
      }
    }
    expect(DEATH_GLYPHS.charm.layers).not.toEqual(DEATH_GLYPHS.lover.layers);
    const marks = portraitDeathMarks(['wolf', 'poison', 'hunt', 'dream', 'pure_white']);
    expect(marks[3].x + marks[4].x + marks[4].size).toBeCloseTo(1);
    expect(marks[0].y + marks[4].y + marks[0].size).toBeCloseTo(1);
  });
});
