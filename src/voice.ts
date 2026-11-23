// The building card's opening sentence (#81): what the people who live or work there would say about its first reason,
// or about an ordinary good day. Copy only; every line maps from a reason inspectBuilding already gives (BuildingReport.why).
// Tone (#81): short, quiet, light and smells; bad news is said softly, as what one sees. No names yet: shop and street names
// come in a later slice.
import { zh } from './i18n';
import type { BuildingReport, Why } from './inspect';

export type Voice = 'home' | 'shop' | 'mill' | 'farm' | 'forest' | 'mixed';
type Lines = string[] | Partial<Record<Voice, string[]>>;

export const GOOD: Record<Voice, string[]> = {
 home: [
  zh('傍晚从街口走回来，楼下的灯一盏一盏亮了。住在这里，很安心。'),
  zh('周末在阳台晒被子，太阳的味道能留一整晚。'),
  zh('邻居送来一袋橘子。这条街上的人，见面都会点点头。'),
  zh('早上拉开窗帘，街上已经有人在扫地了。日子过得很安稳。'),
 ],
 mixed: [
  zh('楼下的店开着门，楼上晾着衣服。下楼买东西，只要走几级台阶。'),
  zh('早上醒来，先闻到的是楼下飘上来的香味。'),
  zh('店里的灯关了，楼上的灯又亮了。这栋楼一整天都有人在。'),
 ],
 shop: [
  zh('开门的时候，熟客已经在门口等着了。今天也会是平常的一天。'),
  zh('午后客人不多，店里有一点暖暖的光。账本记得很整齐。'),
  zh('傍晚收摊前，常有孩子跑进来买一样小东西。生意不坏。'),
 ],
 mill: [
  zh('机器的声音很稳。午休的时候，大家在门口晒一会儿太阳。'),
  zh('货一车一车送出去。下班的路上，还看得见晚霞。'),
  zh('学徒今天第一次独自做完一件活。师傅没说话，只是点了点头。'),
 ],
 forest: [
  zh('林子里很静。只听得见鸟叫，和远处锯木头的声音。'),
  zh('树叶又换了颜色。路过的人，常常停下来看一会儿。'),
  zh('早上的雾还没散，伐木的人已经进了林子。种下的小树，也长高了。'),
 ],
 farm: [
  zh('地里的苗长得很齐。风吹过去，像一片浅浅的海。'),
  zh('收成装满了车，往城里送。泥土的味道很好闻。'),
  zh('早上露水还没干，田埂上已经有人在走了。'),
 ],
};

export const SAYS: Record<Why, Lines> = {
 noFood: [
  zh('傍晚去买菜，架子上只剩一点点了。'),
  zh('附近的店常常空着货架。晚饭的菜，要走很远才买得齐。'),
  zh('冰箱里的东西越来越少。最近的晚饭，常常是一碗白粥。'),
 ],
 noStock: [
  zh('货架空了一半。早上进的货，中午就卖完了。'),
  zh('客人来问的东西，常常没有。只能说一句，明天再来看看。'),
  zh('送货的车来得越来越少，冷柜里空出了好几格。'),
 ],
 noCrops: [
  zh('原料没有送来，机器停了半天。'),
  zh('仓库里空出了一大块。大家在等田里的作物运过来。'),
  zh('今天只开了一条线。剩下的人坐在门口，看着路的那一头。'),
 ],
 // #103: daily goods and appliances. Softer than food: an inconvenience, not a hunger.
 noDaily: [
  zh('想换一把椅子，店里说要等城外的货。先将就着坐吧。'),
  zh('洗衣粉用完了。附近的店，这几天都没有进货。'),
  zh('搬进来的时候缺一张桌子。到现在，吃饭还在纸箱上。'),
 ],
 noAppl: [
  zh('电饭锅坏了，店里说新的还没到。这几天只好煮面。'),
  zh('想买一台风扇。问了两家店，都说卖完了。'),
  zh('楼里的人都在等新到的电器。电梯口贴着一张告示。'),
 ],
 // #103 step 3: money, said softly. Homes that cannot afford everything; businesses that are losing money.
 poor: [
  zh('这个月先买米和菜。想换的东西，写在冰箱上的纸条里。'),
  zh('路过电器店，在橱窗前站了一会儿。等下个月的工资吧。'),
  zh('家里有人还在找工作。买东西的时候，会多看一眼价钱。'),
 ],
 loss: {
  shop: [zh('今天的客人不多。收银台的抽屉，比上个月轻一些。'), zh('进的货有点贵，价钱又不好再涨。账本上的数字，是红的。'), zh('店里的灯，比以前早一点关了。')],
  mill: [zh('订单少了，下午停了一条线。大家早一点下班。'), zh('原料运得远，价钱也贵。这个月的账，不太好看。'), zh('做好的货堆在门口，等人来拉。')],
  farm: [zh('收成不错，可是卖不上价。算下来，这季没赚到什么。'), zh('车装好了，却不知道往哪里送。'), zh('田里的活没少干。账本上，还是差一点。')],
  forest: [zh('木头砍下来，堆在林边。来收的人，最近很少。'), zh('锯好的木料淋了雨。这个月，没卖出几车。'), zh('林子还是很静。只是算账的时候，大家都不说话。')],
 },
 noWood: [
  zh('木料没有送来，刨床停了一下午。'),
  zh('仓库里只剩几块边角料。大家在等林场的车。'),
  zh('做到一半的柜子靠在墙边，等着木头运过来。'),
 ],
 noParts: [
  zh('零件还在城外。流水线空着，屏幕一直亮着待机。'),
  zh('今天没有零件送来。工程师在桌上画了一下午的图。'),
  zh('货车进不来，零件也到不了。组装台上落了一层薄灰。'),
 ],
 surplus: [
  zh('今年收得很多，可是没有地方送。筐子在仓库里堆得很高。'),
  zh('收成用不完。熟透的那些，只好留在地里。'),
  zh('装好的车停在田边，一直没有等到来收的人。'),
 ],
 noPower: [
  zh('水电还没有接到这里。天黑以后，窗口一直是暗的。'),
  zh('水龙头拧开是干的。大家都在等水电接过来。'),
  zh('这里还没有通水电。屋子里很安静，什么也开不了。'),
 ],
 lowPower: [
  zh('灯有时会暗一下，水也时大时小。'),
  zh('晚饭的时候常常停电。大家已经习惯在桌上放一支蜡烛。'),
  zh('水电总是不太够用。用水要错开时间，像是在排队。'),
 ],
 cutoff: [
  zh('这条街还没有接到城外的路。隔壁的空房子，窗帘一直没有挂上。'),
  zh('路走到头就断了。搬家的车，找不到开进来的路。'),
  zh('从城外来的人，到不了这里。楼道里一直很安静。'),
 ],
 noMigrants: [
  zh('楼里还有几间空房。最近没什么人来看房子。'),
  zh('隔壁一直没有人搬来，门口的信箱落了一层灰。'),
  zh('城外的人好像还没听说这里。空着的窗口，晚上是暗的。'),
 ],
 safety: [
  zh('派出所和消防站都离得远。夜里有一点声响，就会醒过来。'),
  zh('附近没有派出所，也没有消防站。睡前会把门窗再检查一遍。'),
  zh('这一带晚上很暗，也很少听到警笛。大家早早就回家了。'),
 ],
 police: [
  zh('晚上回家的路有点暗，很少看到巡逻的人。'),
  zh('附近没有派出所。晚上锁门的时候，会多看一眼。'),
  zh('自行车放在楼下，总有点不放心。'),
 ],
 fire: [
  zh('消防站离得很远。做饭的时候，会多留意一下灶台。'),
  zh('楼道里放着一只灭火器。附近没有消防站，大家都记着它在哪里。'),
  zh('冬天生炉子的时候，心里总有一点不踏实。消防站太远了。'),
 ],
 care: [
  zh('上学和看病都要走很远。家里有老人和孩子，出门总要盘算一下。'),
  zh('附近没有小学，也没有诊所。日子过得小心翼翼的。'),
  zh('孩子上学的路很长，奶奶看病的路也很长。'),
 ],
 school: [
  zh('孩子上学要走很远。冬天的早上，出门时天还是黑的。'),
  zh('附近没有小学。孩子每天背着书包，走过好几个路口。'),
  zh('放学的孩子回来得很晚。路灯亮了，才听见楼道里的脚步声。'),
 ],
 clinic: [
  zh('去诊所要走很远。下雨天，奶奶就不出门了。'),
  zh('感冒了也只能在家躺着，诊所太远了。'),
  zh('附近没有诊所。药箱里的药，大家都省着用。'),
 ],
 overload: [
  zh('附近的人越来越多了。去办事的时候，前面总排着很长的队。'),
  zh('学校和诊所里都挤满了人。大家在等，谁也不说话。'),
  zh('人多了，那边有点忙不过来。今天又白跑了一趟。'),
 ],
 park: [
  zh('附近没有可以散步的地方。孩子们只能在楼下的路边玩。'),
  zh('想找一块草地坐一坐，要走很远。'),
  zh('周末的早上，不知道该去哪里走走。'),
 ],
 smog: {
  home: [
   zh('风从那边吹来的时候，衣服就不晾在外面了。'),
   zh('空气里有一点烟的味道。孩子们在外面玩的时间变短了。'),
   zh('窗台上落了一层灰，擦了又落。'),
  ],
  mill: [
   zh('窗外的空气灰灰的。来看场地的人，转了一圈就走了。'),
   zh('空气不太好。来谈合作的人，坐了一会儿就走了。'),
   zh('桌上的图纸，傍晚会落一层薄灰。'),
  ],
  farm: [
   zh('叶子上落了一层灰。今年的收成，可能要少一点。'),
   zh('空气里有烟的味道。田里的苗，长得比去年慢。'),
   zh('雨水落下来带着灰。地里的人抬头看了很久。'),
  ],
  forest: [
   zh('叶子上蒙了一层灰。新栽的树苗，长得有点慢。'),
   zh('风里有烟的味道。林子边上的树，颜色淡了一些。'),
   zh('下过雨，树干上留着一道道灰。林子里也闷闷的。'),
  ],
 },
 smogShop: [
  zh('烟从街那头飘过来，客人走到门口又转身了。'),
  zh('空气不太好，门口的花总是蔫蔫的。'),
  zh('橱窗擦了又落灰。路过的人，都走得很快。'),
 ],
 noise: [
  zh('窗外的声音很少停下来。已经习惯了，但还是希望安静一点。'),
  zh('午睡的时候，总被外面的声音吵醒。'),
  zh('关上窗也听得见街上的动静。夜里睡得很浅。'),
 ],
 stranded: [
  zh('出了门，不知道走哪条路才能去上班。'),
  zh('家里有人想找工作，可是从这里走不到任何店和工坊。'),
  zh('每天早上，有人在路口站了很久，又回家了。'),
 ],
 noJob: [
  zh('楼里有几个人还没找到工作。白天，他们在楼下的长椅上坐着。'),
  zh('附近的店和工坊都不缺人了。投出去的简历，还没有回音。'),
  zh('早上出门的人少了几个。阳台上的衣服，白天也有人收。'),
 ],
 commute: [
  zh('上班要走很久。天还没亮就出门，回来时路灯已经亮了。'),
  zh('每天花在路上的时间，比吃饭的时间还长。'),
  zh('在车上睡了一觉，醒来还没有到。'),
 ],
 tax: {
  home: [
   zh('这个月的税单比上个月厚。晚饭桌上，大家多算了一会儿账。'),
   zh('税又涨了一点。家里把买新衣服的事，往后放了放。'),
   zh('收到税单的那天，楼里好几家都早早关了灯。'),
  ],
  mill: [
   zh('税单寄到了。机器还在转，师傅的眉头却没有松开。'),
   zh('税又涨了。今年添新机器的事，先放一放。'),
   zh('账算到很晚。税交完，剩下的不多了。'),
  ],
  farm: [
   zh('税单夹在农具中间，看了好几遍。'),
   zh('税又涨了。今年想多买的种子，少买了一些。'),
   zh('卖完收成，交完税，剩下的刚够过冬。'),
  ],
  forest: [
   zh('税单夹在伐木的账本里，看了好几遍。'),
   zh('税又涨了。今年要补种的树苗，少买了一些。'),
   zh('卖完木头，交完税，剩下的刚够修好锯子。'),
  ],
 },
 taxShop: [
  zh('税又涨了一点。老板合上账本，看了很久窗外。'),
  zh('这个月的税单比上个月厚。价签改了又改，最后还是没改。'),
  zh('交完税，进货的钱少了一些。货架上空出了一格。'),
 ],
 gloomy: [
  zh('住在这里的人，最近都不太爱说话。'),
  zh('楼里亮着的窗少了。有人在想要不要搬走。'),
  zh('楼下见面的时候，大家只是点点头，很快就走开了。'),
 ],
 quiet: {
  shop: [
   zh('这条街走过的人不多。一个下午，只卖出了几样东西。'),
   zh('门口的街有点冷清。老板靠在柜台边，看着对面的屋顶。'),
   zh('这一带还不太热闹。想开店的人，来看过又走了。'),
  ],
  mill: [
   zh('这一带有点偏。来谈生意的人，找了很久才找到。'),
   zh('周围空荡荡的。下班以后，连吃饭的地方都要走很远。'),
   zh('附近没什么人来。厂房的门，常常一整天都关着。'),
  ],
  farm: [
   zh('田边的路很少有人走。收成要运很远才卖得出去。'),
   zh('这一带很冷清。来帮忙收割的人，一年比一年少。'),
   zh('附近没什么人家。傍晚的田里，只听得见虫叫。'),
  ],
  forest: [
   zh('林子边的路很少有人走。木头要运很远才卖得出去。'),
   zh('附近没什么人家。傍晚的林子里，只听得见鸟叫。'),
   zh('这一带很冷清。来林场帮忙的人，一年比一年少。'),
  ],
 },
 movingIn: [
  zh('楼下停着搬家的车。新邻居正在往楼上搬纸箱。'),
  zh('新刷的墙还有一点油漆味。陆续有人搬进来了。'),
  zh('窗台上多了几盆花。这栋楼慢慢热闹起来了。'),
 ],
 vacant: {
  shop: [
   zh('卷帘门还拉着，门口贴的纸被风吹得卷了边。'),
   zh('店里空空的，只有午后的光照进来。'),
   zh('还没有人来开店。玻璃上落了一层薄灰。'),
  ],
  mill: [
   zh('厂房还空着。偶尔有人来看一看，又走了。'),
   zh('大门上了锁，院子里长出了几棵草。'),
   zh('机器还盖着布，等第一个来上班的人。'),
  ],
  farm: [
   zh('地还荒着，长了一片野草。'),
   zh('田埂修好了，还没有人来种。'),
   zh('这块地空着。风吹过的时候，只有草在动。'),
  ],
  forest: [
   zh('树苗刚种下，还没有人来照看。'),
   zh('林子里的小屋空着，门口堆着落叶。'),
   zh('这片地还空着。风吹过的时候，只有草在动。'),
  ],
 },
};

// A mixed-use home on a good day talks about the shop downstairs (#81), by its kind.
export const DOWNSTAIRS: Record<string, string> = {
 面包房: zh('楼下是面包房。早上醒来，先闻到的是黄油的味道。'),
 食堂: zh('楼下是食堂。中午的时候，楼道里飘着味噌汤的香气。'),
 拉面店: zh('楼下是拉面店。夜里回家，暖帘后面的灯总还亮着。'),
 书店: zh('楼下是书店。下雨天，会先下楼翻一会儿书再回家。'),
 花店: zh('楼下是花店。窗台上的花，都是从楼下买来的。'),
 喫茶店: zh('楼下是喫茶店。午后的咖啡香，会一直飘到阳台上。'),
 杂货铺: zh('楼下是杂货铺。缺了什么，穿着拖鞋下楼就能买到。'),
 青果店: zh('楼下是青果店。门口的水果，每天都换一点颜色。'),
 理发店: zh('楼下是理发店。转灯亮着的时候，门口总有人在聊天。'),
 汤屋: zh('楼下是汤屋。洗完澡出来，夜风吹在脸上很舒服。'),
};
// Reasons about the shop on a mixed-use building's ground floor; the rest of its reasons are the residents'.
const SHOP_FLOOR = new Set<Why>(['noStock', 'quiet', 'smogShop', 'taxShop', 'vacant']);
export function voiceOf(zone: number, why?: Why): Voice | null {
 if (zone === 2) return 'shop';
 if (zone === 3) return 'mill';
 if (zone === 8) return 'farm';
 if (zone === 9) return 'forest';
 if (zone === 6) return why && SHOP_FLOOR.has(why) ? 'shop' : why ? 'home' : 'mixed';
 return zone === 1 || zone === 4 || zone === 5 ? 'home' : null;
}

/** The card's opening sentence: about its first (most important) reason, or a good day when it has none. Fixed per
 * building and reason (rotates by building id), so reopening the card says the same thing. null for unzoned buildings. */
export const TOURIST_VOICE_THRESHOLD = 50;
export const touristVoice = (tourists: number) => tourists > TOURIST_VOICE_THRESHOLD ? zh('车窗外的河面闪着光。下次，也想在这里多住一晚。') : null;
export const touristShopVoice = (tourists: number) => tourists > TOURIST_VOICE_THRESHOLD ? zh('今天多了些拿着车票的客人。多烤的一盘面包，午后也卖完了。') : null;
export function voiceLine(r: Pick<BuildingReport, 'id' | 'zone' | 'why'> & Partial<Pick<BuildingReport, 'shop' | 'shopName' | 'tourists' | 'age' | 'recentMoveIn'>>): string | null {
 const why = r.why[0] as Why | undefined, v = voiceOf(r.zone, why);
 if (!v) return null;
 const age = r.age, resident = v === 'home' || v === 'mixed';
 const speaker = resident && age ? age[0] >= .3 ? 'child' : age[2] >= .4 ? 'elder' : age[1] >= .7 && r.recentMoveIn ? 'couple' : null : null;
 if (speaker) {
  const voices = AGE_VOICES[speaker], said = why ? SAYS[why] : null;
  const reason = said ? Array.isArray(said) ? said : said.home : null;
  const line = reason?.length ? reason[r.id%reason.length] : voices.lines[r.id%voices.lines.length];
  return `${line} ——${voices.signature}`;
 }
 if (!why && (v === 'shop' || v === 'mixed') && touristShopVoice(r.tourists ?? 0)) return touristShopVoice(r.tourists ?? 0);
 if (v === 'mixed' && r.shop && DOWNSTAIRS[r.shop]) {
  const line = DOWNSTAIRS[r.shop];
  return r.shopName ? line.replace(/^[^。.]*/, zh`楼下是${r.shopName}`) : line;
 }
 const said = why ? SAYS[why] : GOOD[v], lines = Array.isArray(said) ? said : said[v] ?? [];
 return lines.length ? lines[r.id % lines.length] : null;
}
export const AGE_VOICES = {
 child: { signature: zh('放学路上的孩子'), lines: [zh('今天和同学一起走回家。书包里装着一片落叶。'), zh('放学以后，想在公园多玩一会儿。')] },
 couple: { signature: zh('刚搬来的年轻夫妇'), lines: [zh('纸箱还没拆完。窗边先摆了一盆花。'), zh('第一次一起在这条街买菜。慢慢记住了店主的脸。')] },
 elder: { signature: zh('住了很多年的老人'), lines: [zh('在这里住了很多年。树荫又长大了一点。'), zh('午后坐一会儿。街上的脚步声，都很熟悉。')] },
};
