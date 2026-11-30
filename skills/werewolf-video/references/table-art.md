# 月影议事厅身份与技能原画

网页与视频使用同一套透明 WebP。编号和可见身份固定在头像下沿，身份尚未公开时只保留席号与姓名。下表按从左至右、从上至下的顺序列出图格。技能的道具和接触效果独立运动，锚定已授权事件的目标席侧面。人物和底图保持清晰。

| 图集 | 第一行 | 第二行 | 第三行 |
| --- | --- | --- | --- |
| [身份徽章](../../../apps/web/public/art/moon-village/role-tokens-v2.webp) | 空格、平民、狼人、预言家 | 女巫、守卫、猎人、白痴 | 狼王、奇迹商人、魔镜少女、觉醒隐狼 |
| [技能道具](../../../apps/web/public/art/moon-village/skill-actions-v2.webp) | 守护、查验、用毒 | 开枪、狼刀、模仿 | 用解药、赠礼、移交警徽 |
| [技能接触效果](../../../apps/web/public/art/moon-village/skill-impacts-v2.webp) | 盾面受力、镜光折射、毒液飞溅 | 弹着火花、爪痕、镜片分离 | 解药落滴、封蜡裂开、警星扣合 |

## 身份徽章生图提示词

平民使用穿素白衬衫的村民半身像，猎人使用木托猎枪，预言家使用紫晶魔杖。女巫保留原画中的祖母绿药瓶，守卫保留孔雀蓝盾心。身份未获授权时不绘制图标、文字或底板。九个重绘身份的实际输入如下。

```text
给手绘奇幻村庄桌游《月影议事厅》画一张真正能在小头像上当身份标记的透明 PNG 原画图集。正方形画布，严格三列三行，每个格子正方形、完全独立，居中，一个有分量的主形，四边留出至少14%真透明，绝不画格线。目标显示尺寸为22像素，先确定黑白剪影能一眼分辨，再上色。统一的高级桌游插画质感，清晰硬边、少量手绘明暗、饱满材料表面、有厚度，不许把所有图标装进一种金框或徽章，不堆小珠宝纹饰，不画文字数字，不画武器操作结构。每格要有自己明确的主色、轮廓、朝向。所有透空区域是真透明，包括人物轮廓外。
按此阅读顺序，不得调换：第一行左格是平民。朴素普通村民真实半身人像，正面、温和圆脸、棕色短发、敞领的素白亚麻衫加浅褐短背心。头、双肩、白衣领形成一眼可认的宽而稳的人形，生动但衣服只用两三块大色面；无帽、无工具、无麦穗，不作任何职业指代，不画田地。第一行中格是狼人。深红毛发、侧面向上长啸的一整颗狼头，长口鼻与一颗亮白尖牙破出剪影；没有耳饰或配件。第一行右格是预言家。单支斜向右上举起的紫晶预言魔杖；夸张的大块菱形紫晶杖头、细长微弯的深色杖身，握柄末端与晶体亮度对比强烈，整体优雅如一条斜惊叹号。不要画眼睛、法阵、书、镜子、烟雾。
第二行左格是猎人。单独一把传统木托猎枪的侧面全貌，暖栗色的宽厚枪托在左下、细长的深铁色枪管朝右上，枪托到枪管的外轮廓必须完整，显示小图时也能一眼认出是猎枪。作为桌游道具图标，不画人物、弓、箭、子弹、准星或背景。第二行中格是白痴。单顶暖象牙白与柿橙拼色的双尖小丑帽，两尖向左右垂下，末端两个圆铃，黑白剪影非常宽。第二行右格是狼王。单只正面宽厚的炭褐狼爪，四根夸大的金色爪尖，一顶短朱红尖冠压在爪心；是宽爪与王权组合的明确剪影，不要画成另一颗普通狼头。
第三行左格是奇迹商人。一只鼓鼓的赭色皮钱袋，梨形大底、收紧的青绿抽绳口、一片宽补丁，整体一个厚实的道具轮廓，不画散落硬币。第三行中格是魔镜少女。一柄竖直冰蓝色手镜，椭圆大镜面、银色短柄、玻璃上一块贯穿的斜白反光，有明确镜柄，表面干净无边饰。第三行右格是觉醒隐狼。正面一副深靛紫狼形半面具，两只高而尖的耳朵形成窄而高的轮廓，左半露出一道青绿的窄眼光和断开的一角；与红色侧面狼头及金色宽爪截然不同。九个角色轮廓必须互相区别。禁用厚外圈、统一底盘、孤立的彩色碎像素、布满轮廓的金色花纹、投在背景上的阴影或灰色磨砂底。
```

## 技能道具生图提示词

```text
Create a production-ready 3×3 transparent VFX action-prop atlas, 1:1 square canvas. Nine separate directional, asymmetrical mini action paintings for a hand-painted high-budget anime tabletop mystery set in a moonlit European village. EACH cell is square, no visible cell edges. TRUE transparent empty alpha everywhere outside each object, wide 15% transparent margins, no background, no planes or noise, no lettering. This atlas is for moving real objects through space in a game. Strictly no crowns, no tiaras, no laurels, no halos, no curved decorations around an empty center, no frames, no crest badges, no radial ornament. Objects fill the middle of their cells with a big single silhouette readable at fifty pixels. Crisp gouache ink contours, deliberate volume, selective bright specular edge, exquisitely modelled enamel, strict silhouettes. Use identical scale and native transparent alpha, no grey checkerboard or glow fog. Every object is isolated, separate and fully inside its own cell. Read order: row 1 column 1 a big deep teal kite shield, broad steel shoulders tapering into one clear sharp low point, three-quarter angle facing upper left, convex turquoise metal surface, one central silver ridge with brass rivets, a physical shield raised to block an incoming attack, NO wings/crown/antlers/frame/sparks. Row 1 column 2 a slim silver magnifying lens tilted diagonally, violet cut-glass lens illuminated from within, engraved handle. Row 1 column 3 a narrow dark glass ampoule uncorked and tilting to pour a vivid purple drop. Row 2 column 1 a diagonal hot copper projectile with short nib of burnt orange smoke, freeze-frame of a hunter's shot, no gun. Row 2 column 2 three angular red slash strokes, claw marks, energetic angular taper not an arc. Row 2 column 3 two overlapping dark blue translucent silhouettes of the same theatre mask, asymmetrical, different depth. Row 3 column 1 a tilted emerald antidote vial with a clear neck and one falling turquoise drop; distinct from poison. Row 3 column 2 a tiny open bronze merchant's casket with deep amber silk and a glowing sealed stone, three-quarter corner view, entirely one object. Row 3 column 3 one simple heavy six-point brass sheriff star with one central indigo enamel disk and a dull silver safety pin, viewed three-quarter slightly sideways, straight geometric points, NO TRAIL and no crown. Nine beautifully crafted directional objects on completely clear alpha. All objects contained by their respective cells, no cell coordinate labels.
```

## 技能接触效果生图提示词

```text
A professional hand-painted 2D animation FX cel exposure sheet: nine distinct isolated transient impacts in a strict 3 by 3 equal square grid, blank transparent native alpha behind each. Action game visual effects, clean Japanese animation language of tapered knife-sharp shapes, well defined edges and negative space; sparks have internal structure and sharp warm centers. NOT a collection of icons. No ring, crown, circle, halo, laurel, shields, heads, frames, texts or grid lines, no haze/bloom/background. Sized to read at 40 px. Each asymmetric short impact has an identifiable direction; every cutout contained in center 65 percent of cell, outside perfectly transparent. Row one: first, a metal shield impact glancing off to upper LEFT, compact warm white contact flash with two short brass ricochet chips and one diagonal tapered teal spark; second, one fine diagonal lavender beam refracted through glass with two tiny facets separating; third, a purple droplet bursting downwards into a wet pointed splash. Row two: first, an angular orange/copper bullet impact: one white-hot point and three hairline fan-shaped sparks in its wake; second, three offset deep scarlet tapered paint-chip-like pieces cut into the air down-right, absolutely no blood or fluids; third, four dark blue paper-like mirror splinters dispersing slightly obliquely as a ghostly mask coalesces. Row three: first, a clean pale jade liquid droplet touching water, stylized luminous slim upward splash, not a ring; second, two amber seal wax flakes knocked apart with a tiny crease of amber light; third, two subdued warm brass pin-clasp glints, compact single contact at one spot, refined and understated. Treat this as real in-between VFX drawing for cutout animation. No whole-scene gradients and no grey backdrop. Nine separate true transparent alpha paintings.
```
