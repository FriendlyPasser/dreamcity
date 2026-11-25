// Tool bar, density picker, info layers and rail icons — presentation catalogs only (#30). No DOM, no game state.
import { zh, pick } from './i18n';
import { SERVICE_KINDS, type Zone, type ServiceKind } from './core';
import { ROAD_COST, TREE_COST, SERVICES } from './sim';
import { DECORS } from './decor';

export type Tool = 'select'|'road'|'zoneR'|'zoneC'|'zoneI'|'service'|'transit'|'tree'|'erase';
export const TOOLS:Tool[]=['select','road','zoneR','zoneC','zoneI','service','transit','tree','erase'];
export const TOOL_INFO:Record<Tool,{icon:string;label:string;desc:string;hint:string}>={
 select:{icon:'↖',label:zh('浏览'),desc:zh('浏览城市'),hint:zh('拖动探索 · 点击车辆或行人跟拍 · I 或 Alt＋点击拾取工具')},
 road:{icon:'═',label:zh('道路'),desc:zh('道路'),hint:zh`拖动铺设 L 形道路 · 可选步行商店街 / 小路 / 街道 / 大道 · 街道 ¥${ROAD_COST}/格`},
 zoneR:{icon:'⌂',label:pick('住宅区','Homes'),desc:zh('住宅区'),hint:zh('拖动框选 · 靠近道路的空地会长出住宅')},
 zoneC:{icon:'▤',label:pick('商业区','Shops'),desc:zh('商业区'),hint:zh('拖动框选 · 居民多了，小店就会开张')},
 zoneI:{icon:'⚙',label:pick('工业区','Industry'),desc:zh('工业区'),hint:zh('拖动框选 · 提供岗位；可选工业、科技园或农业')},
 service:{icon:'⚑',label:zh('公共'),desc:zh('公共设施'),hint:zh('选一种设施，点击临路空地建造 · 2×2')},
 transit:{icon:'⊟',label:zh('公交'),desc:zh('公交、电车、地铁、渡轮与线路'),hint:zh('建站：点击路边空地 · 线路：依次点击车站，再点「开通」 · 街区起铺电车轨道，梦城起建地铁 · 河港起连接客运码头')},
 tree:{icon:'♧',label:zh('树木'),desc:zh('树木与街景装饰'),hint:zh(`点击种树或摆装饰 · 不必临街 · 提升周边地价`)},
 erase:{icon:'⌫',label:zh('拆除'),desc:zh('拆除'),hint:zh('点击建筑拆除，拖动清空道路与分区')},
};
// The 树木 tool's options (#78): a street tree (-1) or one of the street decorations (index into DECORS). [option, name, tile line, hint].
export const GREENS:[number,string,string,string][]=[[-1,zh('银杏树'),zh`¥${TREE_COST} · 净化空气`,zh('银杏或樱花，随季节换颜色，还能吸一点周边的污染')],
 ...DECORS.map((d,i)=>[i,d.label,`¥${d.cost} · 1×1`,d.line] as [number,string,string,string])];
export const PAUSE_ICON='<svg viewBox="0 0 12 12" width="0.95em" height="0.95em" aria-hidden="true" style="vertical-align:-0.1em"><rect x="2" y="1.5" width="2.8" height="9" rx="0.8" fill="currentColor"/><rect x="7.2" y="1.5" width="2.8" height="9" rx="0.8" fill="currentColor"/></svg>';
export const SPEED_GLYPH=['⏸','▶','▶▶','▶▶▶'],SPEED_LABEL=[zh('暂停'),zh('一倍速'),zh('二倍速'),zh('三倍速')];
// The 住宅区 tool paints one of four residential zones, picked in the tool bar: low, medium or high density, or mixed-use.
// [zone, name, tile line, tool hint]; the hints state each type's trade-off (#27, numbers from `npm run balance`).
export const DENSITIES:[Zone,string,string,string][]=[[4,zh('低密度'),zh('独栋小屋 · ≤2 层'),zh('独栋小屋：居民最少、满意度最高，对水电和学校诊所压力小 · 最多 2 层')],[1,zh('中密度'),zh('住宅与公寓 · ≤5 层'),zh('花园住宅与城市公寓：人口与满意度均衡 · 最多 5 层')],
 [5,zh('高密度'),zh('高层公寓 · ≤10 层'),zh('高层公寓：同样占地住得最多、税收最高，但待业和通勤更多，学校诊所容易超负荷 · 最多 10 层')],[6,zh('商住一体'),zh('底商 + 住宅 · ≤4 层'),zh('底层商铺、楼上住宅：自带岗位、通勤最短，但住的人比中密度少，要有商业需求才住得满 · 最多 4 层')]];
// The 工业区 tool paints one of four job zones, picked the same way: workshops, a tech park, farmland or forestry (#103).
// Same tuple shape as DENSITIES.
export const INDUSTRIES:[Zone,string,string,string][]=[[3,zh('工业'),zh('小工坊 · ≤2 层'),zh('小工坊：同样占地岗位最多，但污染和噪音会拉低周边地价 · 最多 2 层')],
 [7,zh('科技园'),zh('科技厂房 · ≤3 层'),zh('科技厂房：几乎没有污染，可以挨着住宅；地价越高越容易招满，怕周边污染 · 最多 3 层')],
 [8,zh('农业'),zh('农田 · 1 层'),zh('农田：岗位少，安静无污染，还能净化周边 5 格的污染；放在工厂和住宅之间当绿色隔离带 · 只有 1 层')],
 [9,zh('林场'),zh('林场 · 1 层'),zh('林场：种树产木材，工坊把它做成日用品；岗位最少，树随季节变色，抬高周边地价 · 只有 1 层')]];
// Indexed by zone: none, medium residential, commercial, industrial, low residential, high residential, mixed-use, tech park, farmland, forestry.
export const ZONE_COLOR=[0,0x6cc497,0x86a5e8,0xf2b84b,0xaedb8c,0x3f9f86,0xb595dd,0x7cc6d6,0xa97c50,0x5e8c4a];
// Info layers: value read from the analysis, and whether high is good.
// supply (#53): how well each building is supplied in the food chain (fed homes, stocked shops, busy workshops and farms).
// supplyDaily / supplyAppl (#103 step 5): the same for daily goods and appliances; reached from the industry panel.
// transit (#57): walking catchment of bus stops, with each line's route drawn in its colour.
export type Layer='none'|'workAccess'|'traffic'|'happiness'|'pollution'|'noise'|'supply'|'supplyDaily'|'supplyAppl'|'transit'|'age'|'wealth'|'health'|'highschool'|'library'|Exclude<ServiceKind,'utility'>;
export const LAYERS:[Layer,string][]=[['none',zh('无')],['workAccess',zh('当前就业可达性')],['traffic',zh('交通拥堵')],['happiness',zh('满意度')],['pollution',zh('污染')],['noise',zh('噪音')],['supply',zh('食物供应')],['supplyDaily',zh('日用品供应')],['supplyAppl',zh('电器供应')],['transit',zh('公共交通')],['age',zh('年龄结构')],['wealth',zh('富裕程度')],['health',zh('健康')],['highschool',zh('中学覆盖')],['library',zh('图书馆覆盖')],['garbage',zh('垃圾')],...SERVICE_KINDS.filter(k=>k!=='utility'&&k!=='garbage').map(k=>[k,zh`${SERVICES[k].label}覆盖`] as [Layer,string])];
// Rail icons: one line-icon set (24×24, round 1.8px strokes in currentColor) so every entry reads alike.
const svg=(d:string)=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICON={
 people:svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.8 14.2c2.3.2 4 1.9 4.6 4.8"/>'),
 heart:svg('<path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"/>'),
 swap:svg('<path d="M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5"/>'),
 bread:svg('<path d="M5 11.5a3.5 3.5 0 0 1 1.5-6.5h11a3.5 3.5 0 0 1 1.5 6.5V19H5z"/><path d="M9 9.5v3M12 9v3M15 9.5v3"/>'),
 bolt:svg('<path d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12z"/>'),
 cloud:svg('<path d="M7.5 18a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17.5 9.5 3.6 3.6 0 0 1 17 18z"/>'),
 sound:svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
 shield:svg('<path d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
 flame:svg('<path d="M12 20.5c-3.6 0-6-2.4-6-5.6 0-3.5 3-5.4 3.6-9.4 2.4 1.4 3.9 3.6 4.1 5.8.8-.6 1.4-1.6 1.6-2.7 1.7 1.6 2.7 3.8 2.7 6.3 0 3.2-2.4 5.6-6 5.6z"/>'),
 book:svg('<path d="M12 6.5C10.3 5.2 7.8 4.5 4.5 4.5v13c3.3 0 5.8.7 7.5 2 1.7-1.3 4.2-2 7.5-2v-13c-3.3 0-5.8.7-7.5 2zM12 6.5v13"/>'),
 cross:svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>'),
 tree:svg('<path d="M12 3.5 6 12h3l-3.5 5h13L15 12h3z"/><path d="M12 17v3.5"/>'),
 bus:svg('<rect x="5" y="3.5" width="14" height="14" rx="3"/><path d="M5 10.5h14M8 20.5v-3M16 20.5v-3"/><circle cx="8.5" cy="14" r=".8"/><circle cx="15.5" cy="14" r=".8"/>'),
 eye:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
 factory:svg('<path d="M3.5 20V10l5 3V10l5 3V6.5h3V20z"/><path d="M3.5 20h17M17.5 6.5V4M7 16.5h1.5M12 16.5h1.5"/>'),
 eyeOff:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 4l16 16"/>'),
 age:svg('<circle cx="8.5" cy="7.5" r="2.8"/><path d="M4 19c.5-3.2 2.2-5 4.5-5s4 1.8 4.5 5"/><circle cx="16.5" cy="11" r="2.1"/><path d="M13.5 19c.4-2.2 1.6-3.5 3-3.5s2.6 1.3 3 3.5"/>'),
 wealth:svg('<path d="M6.5 6.5 15 4.5l1.5 2"/><rect x="3.5" y="6.5" width="17" height="12" rx="2.5"/><path d="M15 10.5h5.5v4H15a2 2 0 0 1 0-4z"/><circle cx="15.5" cy="12.5" r=".5"/>'),
};
export const LAYER_ICON:Record<Layer,string>={garbage:ICON.cloud,none:'',workAccess:ICON.people,traffic:ICON.swap,happiness:ICON.heart,pollution:ICON.cloud,noise:ICON.sound,supply:ICON.bread,supplyDaily:ICON.factory,supplyAppl:ICON.bolt,transit:ICON.bus,age:ICON.age,wealth:ICON.wealth,health:ICON.cross,police:ICON.shield,fire:ICON.flame,school:ICON.book,highschool:ICON.book,library:ICON.book,clinic:ICON.cross,park:ICON.tree};
// Left info rail: [value id, icon, label, click action — a layer or nothing]. Below it, one compact button per remaining info layer.
export const INFO_RAIL:[string,string,string,string][]=[['jobs',ICON.people,zh('居民与岗位 · 点击看人口面板'),'panel:people'],['mood',ICON.heart,zh('满意度 · 点击看图层'),'layer:happiness'],['commute',ICON.swap,zh('平均通勤 · 点击看交通'),'layer:traffic'],['power',ICON.bolt,zh('水电与服务 · 点击看服务面板'),'panel:service'],['food',ICON.factory,zh('产业 · 食物买到 / 需要 · 点击看产业面板'),'panel:industry'],['bus',ICON.bus,zh('公交 · 坐公交上班的占比 · 点击看公交覆盖'),'layer:transit']];
export const RAIL_LAYERS=LAYERS.filter(([k])=>!['none','workAccess','happiness','traffic','supply','supplyDaily','supplyAppl','transit','highschool','library'].includes(k));
export const BAD_HIGH=new Set<Layer>(['pollution','noise','traffic','garbage']);
// Which zone a tool paints; the 住宅区 and 工业区 tools paint the type picked in the tool bar (resZone, indZone).
export const zoneFor = (t: Tool, resZone: Zone, indZone: Zone = 3): Zone | undefined => t==='zoneR' ? resZone : t==='zoneC' ? 2 : t==='zoneI' ? indZone : undefined;
