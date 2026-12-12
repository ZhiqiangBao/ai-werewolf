import { expect, it } from 'vitest';
import { validatePublicationMaterials } from '../../../scripts/video/publication-materials';

it('understands explicit line breaks and limits text exceptions to an actual title instruction', async () => {
  const check = async (coverTitle: string, submittedPrompt: string) => {
    const issues = await validatePublicationMaterials({ roomId: 'r', version: 'v', visibleSourceSeqs: [1],
      copy: '# 标题\n\n天亮之前', coverFile: '', material: { roomId: 'r', version: 'v', title: '天亮之前',
        highlight: { sourceSeqs: [1], description: '警徽移交' }, coverTitle, submittedPrompt } });
    return issues.filter(issue => issue.includes('提示词'));
  };
  const prompt = '唯一文字是标题「天亮」换行「之前」。除此之外不要任何文字。';
  expect(await check('天亮\n之前', prompt)).toEqual([]);
  expect(await check('天亮\n之时', prompt)).toHaveLength(1);
  expect(await check('之前\n天亮', prompt)).toHaveLength(1);
  expect(await check('天亮', '封面主题是天亮。除此之外不要任何文字。')).toHaveLength(1);
  expect(await check('天亮\n之前', prompt + '请制作无字版本。')).toHaveLength(1);
});
