// DOM chrome for the game shell: top bar, drawers, tool dock, dialogs (#30). Catalogs live in tools.ts; this file only
// builds the markup, once at boot. main.ts wires behaviour onto these ids.
import { WASTE, WASTE_KINDS } from './garbage';
import { LANDMARK_KINDS, LANDMARKS } from './landmarks';
import { UNIVERSITY } from './university';
import { LARGE_KINDS, LARGE } from './large';
import { PASSENGER_SITES } from './tourism';
import { FREIGHT_KINDS, FREIGHT_SITES } from './freight';
import { SERVICE_KINDS } from './core';
import { SERVICES, SVC_NAME } from './sim';
import { IND_TAX, RES_TAX, TAX_MAX } from './taxes';
import { ROAD_LEVELS, ROAD_ORDER } from './roads';
import { TRANSIT, LANE_COST, MODES, TRACK, TUNNEL } from './transit';
import { PRESET_LABEL } from './core';
import { CHALLENGES } from './challenges';
const PRESET_HINT = { plain: '一整片平地', valley: '一条河穿过，要架桥', bay: '西南面临海' } as const;
import { TOOLS, TOOL_INFO, SPEED_GLYPH, DENSITIES, INDUSTRIES, GREENS, ICON, LAYERS, LAYER_ICON, INFO_RAIL, RAIL_LAYERS } from './tools';
import { helpParagraphs } from './hints';
import { CLEAN, CLEAN_KINDS, CULTURE, CULTURE_KINDS, NURSERY, LIBRARY, isCulture } from './neighborhood';
import { FUNDING_KEYS, FUNDING_LABELS, fundingOptions, type FundingKey } from './funding';

const fundingControl = (k: FundingKey) => `<label><span>${FUNDING_LABELS[k]}</span><select data-funding="${k}">${Object.entries(fundingOptions(k)).map(([tier, { label }]) => `<option value="${tier}">${label}</option>`).join('')}</select></label>`;

// #112 step 3: sub-rates under a master tax slider, folded away by default.
const taxSplit = (k: 'r' | 'i', title: string, labels: Record<string, string>, group: 'res' | 'ind') =>
 `<details class="tax-split" id="tax-split-${k}"><summary>${title}<span id="tax-split-${k}-note"></span></summary>${Object.entries(labels).map(([sub, name]) =>
  `<label class="slider sub"><span>${name}</span><input type="range" min="0" max="${TAX_MAX}" step="1" data-tax-${group}="${sub}" aria-label="${name}税率"><b id="tax-${group}-${sub}"></b></label>`).join('')}</details>`;

export function mountShell(root: HTMLElement = document.querySelector<HTMLElement>('#app')!) {
 const help=helpParagraphs();
 root.innerHTML = `
 <main id="scene" aria-label="等距城市画布"></main>
 <header class="topbar"><div class="hud" role="group" aria-label="城市概况"><span id="date" class="date"></span><span id="fest" class="fest" title=""></span><span id="clock" class="clock" title="时间 · 季节 · 天气"></span>
 <div class="speeds seg" role="group" aria-label="游戏速度">${[1,2,3].map(i=>`<button data-speed="${i}" aria-pressed="${i===1}" class="${i===1?'active':''}">${SPEED_GLYPH[i]}</button>`).join('')}</div></div>
 <div class="top-actions">
 <button id="btn-settings" class="chip" aria-pressed="false" aria-controls="drawer-settings">设置</button>
 <button id="sound" class="chip round" aria-label="声音" aria-pressed="true">♪</button><button id="help" class="chip round" aria-label="操作说明">?</button><button id="hide-ui" class="chip round" aria-label="隐藏界面 · H" title="隐藏界面 · H" aria-pressed="false">${ICON.eye}</button></div></header>
 <nav class="info-rail" aria-label="城市信息">${INFO_RAIL.map(([id,icon,label,act])=>`<button type="button" id="rail-${id}" class="info-btn" data-info="${act}" aria-label="${label}"><span class="info-icon" aria-hidden="true">${icon}</span><b id="${id}">—</b>${id==='jobs'?'<small id="tourists">游客 0/天</small>':''}<span class="info-tip">${label}</span></button>`).join('')}
 <hr class="rail-sep"><div class="rail-layers">${RAIL_LAYERS.map(([k,n])=>`<button type="button" class="info-btn layer-btn" data-info="layer:${k}" aria-pressed="false" aria-label="${n}图层"><span class="info-icon" aria-hidden="true">${LAYER_ICON[k]}</span><span class="info-tip">${n}</span></button>`).join('')}</div></nav>
 <div class="layer-legend" id="layer-legend" hidden>
 <b id="layer-legend-name"></b>
 <div class="layer-scale"><span id="layer-legend-low">低</span><i></i><span id="layer-legend-high">高</span><small id="layer-legend-note"></small></div>
 <div id="transit-legend" hidden></div>
 <div class="layer-actions"><label for="layer-picker">切换图层</label><select id="layer-picker">${LAYERS.filter(([k])=>k!=='none').map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select>
 <button type="button" id="layer-return">返回普通地图</button></div></div>
 <aside id="drawer-finance" class="drawer" hidden aria-label="财政"><div class="panel-title">财政 · 税率与预算</div><button type="button" class="icon-btn close" data-close-drawer aria-label="关闭">✕</button>
 <details class="funding-box" id="funding-policies">
 <summary>补贴与经费</summary>
 <p class="note" id="funding-status" hidden>财政紧缩中：公交恢复原价，补贴与经费暂停。</p>
 <p class="note">公交降价吸引乘客，但会少收车费、多付补贴。节日经费让庆典更热闹。</p>
 ${FUNDING_KEYS.slice(0, 2).map(fundingControl).join('')}
 <fieldset><legend>产业补贴</legend><p class="note">按岗位补一点钱，帮助招满；不超过该产业的税额。</p>
 ${FUNDING_KEYS.slice(2, -1).map(fundingControl).join('')}</fieldset>
 ${fundingControl('childcare')}
 <p class="note">育儿补贴增加有孩子的家庭收入，也鼓励新生儿。各笔支出月底入账。</p>
 </details>
 ${(['r','c','i'] as const).map((k,i)=>`<label class="slider"><span>${['住宅税','商业税','工业税'][i]}</span><input type="range" min="0" max="${TAX_MAX}" step="1" data-tax="${k}"><b id="tax-${k}"></b></label>${k==='r'?taxSplit('r','按富裕程度细分',RES_TAX,'res'):k==='i'?taxSplit('i','按产业细分',IND_TAX,'ind'):''}`).join('')}
 ${SERVICE_KINDS.map(k=>`<label class="slider"><span>${SVC_NAME[k]}预算</span><input type="range" min="50" max="150" step="10" data-budget="${k}"><b id="budget-${k}"></b></label>`).join('')}
 <div class="drawer-links"><button type="button" id="open-ledger" class="btn-text drawer-link">账本明细与预测 →</button><button type="button" id="open-services" class="btn-text drawer-link">服务详情与覆盖 →</button></div>
 <div id="treasury-box" class="treasury-box" hidden><span id="treasury-sum"></span><button type="button" id="open-treasury" class="btn-text drawer-link">信用金库 ›</button></div>
 <section id="installment-plans" hidden aria-label="待付工程分期"><b>慢慢付，也记得住</b><ul id="installment-list"></ul></section>
 <div class="ledger" id="ledger"></div>
 <details class="trends-box" id="trends"><summary>月度趋势</summary><div class="trend-span" role="group" aria-label="趋势时间范围"><button type="button" data-trend-span="12" aria-pressed="true">近 1 年</button><button type="button" data-trend-span="36" aria-pressed="false">近 3 年</button></div><div id="trend-body"></div></details></aside>
 <aside id="drawer-settings" class="drawer" hidden aria-label="存档与设置"><div class="panel-title">存档与设置</div><button type="button" class="icon-btn close" data-close-drawer aria-label="关闭">✕</button>
 <label class="row city-name-row">城市名称 <input id="city-name" type="text" maxlength="24" placeholder="未命名街区" autocomplete="off"></label>
 <div class="row"><button id="cities" class="btn-text">☰ 我的城市 · 新城市</button><button id="expand-open" class="btn-text" title="查看和购买相邻的地块">⊞ 扩张地图</button><button id="go-free" class="btn-text" title="资金不限、设施全部解锁、整张地图开放；转了就不能再转回">∞ 转为自由建造</button></div>
 <p class="note" id="expand-note"></p>
 <p class="note challenge-note" id="challenge-note" hidden></p>
 <p class="note" id="save-note">城市会自动保存：每月底、改名、切换城市和离开页面时。</p>
 <div class="row"><button id="export" class="btn-text" title="把当前城市导出为文件，可在别的电脑导入">⇪ 导出</button><button id="import" class="btn-text" title="从文件导入，作为一座新城市加入列表">⇫ 导入</button><button id="shot" class="btn-text" title="拍照模式：挑时刻、季节、天气和画幅，存成明信片">⎙ 拍照</button></div>
 <label class="row export-album" title="照片会让文件变大一些（每张几十 KB）"><input type="checkbox" id="export-album"> 导出时带上成长相册</label>
 <input type="file" id="import-file" accept=".json,application/json" hidden>
 <div class="row"><button id="grid" class="btn-text" aria-pressed="false">▦ 网格</button><button id="reset" class="btn-text">◎ 回到中心</button></div>
 <div class="row"><button id="daynight" class="btn-text" aria-pressed="true">☾ 昼夜交替</button><button id="guide-again" class="btn-text">✎ 新手引导</button><button id="hints-again" class="btn-text" title="重置已看过的城市提示">💡 重置提示</button></div>
 <label class="slider"><span>音量</span><input type="range" min="0" max="100" step="5" id="volume"><b id="volume-v"></b></label>
 <p class="note soft">换电脑时用「导出」带走城市，再在新电脑「导入」。</p></aside>
 <div id="debug-panel" hidden><div class="eyebrow">调试 · F3 关闭</div><p id="perf">正在测量…</p><button id="stress" class="btn-text">载入密集测试城</button></div>
 <section id="guide" hidden aria-live="polite"><div class="guide-head"><span id="guide-step"></span><button id="guide-skip" class="btn-text" aria-label="跳过引导">跳过</button></div><b id="guide-title"></b><p id="guide-body"></p><div class="guide-foot" id="guide-actions" hidden><button id="guide-go" type="button" class="btn-text">带我去 ›</button></div></section>
 <div id="expand-bar" hidden role="status"><span id="expand-text"></span><button type="button" id="expand-done" class="btn-text">完成</button></div>
 <div id="banner" role="status" hidden><small>里程碑</small><b id="banner-name"></b><span id="banner-line"></span><em id="banner-reward"></em><small id="banner-skip" hidden>点一下或按任意键跳过</small></div>
 <div class="notices"><div id="toast" role="status" hidden></div><div id="alerts" class="alerts" hidden aria-live="polite"></div></div>
 <div class="dock">
 <section class="tool-context" aria-label="当前工具"><div class="tool-context-head"><b id="tool-name">浏览</b><span id="tool-hint">拖动画面探索</span></div>
 <label id="installment-option" hidden><input id="installment-toggle" type="checkbox"> <span id="installment-price"></span></label>
 <div class="services densities" id="densities" hidden>${DENSITIES.map(([z,n,d])=>`<button class="tile" data-density="${z}" aria-pressed="false"><b><i class="swatch z${z}"></i>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="services densities roadlevels" id="roadlevels" hidden>${ROAD_ORDER.map(l=>`<button class="tile" data-road-level="${l}" aria-pressed="false"><b><i class="swatch road${l}"></i>${ROAD_LEVELS[l].name}</b><span>${ROAD_LEVELS[l].short} · ¥${ROAD_LEVELS[l].cost}/格</span></button>`).join('')}</div>
 <div class="services densities greens" id="greens" hidden>${GREENS.map(([v,n,d])=>`<button class="tile" data-green="${v}" aria-pressed="false"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="services densities industries" id="industries" hidden>${INDUSTRIES.map(([z,n,d])=>`<button class="tile" data-industry="${z}" aria-pressed="false"><b><i class="swatch z${z}"></i>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="transit-box" id="transit" hidden><button id="underground" class="btn-text underground-toggle" aria-pressed="false" title="地下视图 · U">◉ 地下视图 <kbd>U</kbd></button><div class="services densities transitmodes">${([['stop','建站',`路边一格 · ¥${TRANSIT.stopCost} · 月 ¥${TRANSIT.stopUpkeep}`],['line','线路','依次点站 · 再点开通'],['ferry','渡轮线路','依次点客运码头 · 再点开通'],['lane','专用道',`拖过大道 · ¥${LANE_COST}/格`],['tramstop','电车站',`轨道旁一格 · ¥${MODES.tram.stopCost}`],['track','铺轨',`拖过街道 / 大道 · ¥${TRACK.cost}/格`],['metrostation','地铁站',`2×2 · 临街 · 隧道上方 · ¥${MODES.metro.stopCost}`],['tunnel','隧道',`拖动 · ¥${TUNNEL.cost}/格`]] as const).map(([k,n,d])=>`<button class="tile" data-transit="${k}" aria-pressed="false"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="line-draft" id="line-draft" hidden><span id="line-draft-text"></span><button type="button" id="line-save" class="btn-text">开通</button><button type="button" id="line-cancel" class="btn-text">取消</button></div>
 <ul class="line-list" id="line-list" aria-label="公交线路"></ul></div>
 <div class="services" id="services" hidden><div class="svc-groups" role="group" aria-label="公共设施类别">${([['services','公共服务'],['culture','文化'],['energy','清洁能源'],['garbage','垃圾']] as const).map(([k,label],i)=>`<button type="button" class="tile${i?'':' active'}" data-facility-group="${k}" aria-pressed="${!i}"><b>${label}</b></button>`).join('')}</div>
 <div class="svc-size" hidden role="group" aria-label="设施规模"><button type="button" class="tile active" data-size="small" aria-pressed="true"><b>标准</b></button><button type="button" class="tile" data-size="large" aria-pressed="false"><b>大型 · 客运</b></button></div>${SERVICE_KINDS.filter(k=>k!=='garbage').flatMap(k=>k==='school'?[k,'nursery' as const,'library' as const]:[k]).map(k=>{const f=k==='library'?LIBRARY:k==='nursery'?NURSERY:SERVICES[k];return `<button class="tile" data-service="${k}" title="${f.desc}" aria-pressed="false"><b>${f.label}</b><span>¥${f.cost.toLocaleString('zh-CN')} · 月 ¥${f.upkeep}</span></button>`;}).join('')}${LARGE_KINDS.map(k=>`<button class="tile large" hidden data-service="${k}" title="${LARGE[k].desc}" aria-pressed="false"><b>${LARGE[k].label}</b><span>¥${LARGE[k].cost.toLocaleString('zh-CN')} · 月 ¥${LARGE[k].upkeep}</span></button>`).join('')}${LANDMARK_KINDS.map(k=>`<button class="tile landmark" data-service="${k}" title="${LANDMARKS[k].desc}" aria-pressed="false"><b>${LANDMARKS[k].label}</b><span>¥${LANDMARKS[k].cost.toLocaleString('zh-CN')} · 3×3</span></button>`).join('')}${(Object.keys(PASSENGER_SITES) as (keyof typeof PASSENGER_SITES)[]).map(k=>`<button class="tile passenger" hidden data-service="${k}" title="${PASSENGER_SITES[k].desc}" aria-pressed="false"><b>${PASSENGER_SITES[k].label}</b><span>¥${PASSENGER_SITES[k].cost.toLocaleString('zh-CN')} · 月 ¥${PASSENGER_SITES[k].upkeep}</span></button>`).join('')}${FREIGHT_KINDS.map(k=>`<button class="tile freight" hidden data-service="${k}" title="${FREIGHT_SITES[k].desc}" aria-pressed="false"><b>${FREIGHT_SITES[k].label}</b><span>¥${FREIGHT_SITES[k].cost.toLocaleString('zh-CN')} · 月 ¥${FREIGHT_SITES[k].upkeep}</span></button>`).join('')}
 <button class="tile large" hidden data-service="university" title="${UNIVERSITY.desc}" aria-pressed="false"><b>大学</b><span></span></button>
 ${WASTE_KINDS.map(k=>`<button class="tile" hidden data-service="${k}" title="${WASTE[k].desc}" aria-pressed="false"><b>${WASTE[k].label}</b><span>¥${WASTE[k].cost.toLocaleString('zh-CN')} · 月 ¥${WASTE[k].upkeep}</span></button>`).join('')}
 ${[...CULTURE_KINDS, ...CLEAN_KINDS].map(k=>{ const f=isCulture(k)?CULTURE[k]:CLEAN[k];return `<button class="tile" hidden data-service="${k}" title="${f.desc}" aria-pressed="false"><b>${f.label}</b><span></span></button>`;}).join('')}</div></section>
 <div class="dock-row"><div class="dock-left"><section class="city-box" aria-label="居民与城市进度"><div class="city-pop"><span class="info-icon" aria-hidden="true">${ICON.people}</span><b id="pop">0</b><small>居民</small><button type="button" id="wish-btn" class="wish-btn" aria-expanded="false" aria-controls="wish-list" title="居民心愿">心愿<i id="wish-count" hidden>0</i></button></div><div class="milestone"><div class="ms-head"><b id="ms-name"></b><span id="ms-count"></span></div><div class="meter"><i id="ms-fill"></i></div><small id="ms-next"></small></div></section><section class="demand-box" aria-label="城市需求"><div class="eyebrow">城市需求</div><div class="demand">${['住宅','商业','工业'].map((n,i)=>`<div class="bar" data-z="${i+1}" tabindex="0"><span>${n}</span><div class="meter axis"><i id="d${i}"></i></div></div>`).join('')}</div></section></div>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div><div class="auto-build-controls"><button type="button" id="auto-build" aria-pressed="false" aria-describedby="auto-build-note">自动建设</button><span id="auto-build-note" role="status"></span></div></nav>
 <button type="button" id="hud-money" class="money-box" title="点击查看税收财政" aria-controls="drawer-finance"><span class="eyebrow">资金</span><b id="money">0</b><small>税收 · 财政 ›</small></button></div></div>
 <div id="cost-tag" hidden></div>
 <div id="demand-tip" class="demand-tip" hidden role="tooltip"></div>
 <aside id="building-card" hidden aria-live="polite"><button type="button" id="card-close" class="icon-btn close" aria-label="关闭">✕</button><div id="card-body"></div></aside>
 <dialog id="confirm-dialog"><h2 id="confirm-title">确认</h2><p id="confirm-body"></p><div class="choices" id="confirm-choices"></div></dialog>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>${help.lead}</p>${help.items.map(x=>`<p><strong>${x.title}</strong>：${x.body}</p>`).join('')}<p>${help.foot}</p><button id="close-help" class="btn primary">开始建造</button></dialog>
 <dialog id="welcome" aria-labelledby="welcome-title"><button type="button" id="welcome-close" class="icon-btn close" aria-label="关闭" hidden>✕</button><h2 id="welcome-title">欢迎来到梦城</h2><p id="welcome-intro">一座慢慢长大的小城：铺路、划区、建公共设施，居民会自己搬来。秋天银杏会变黄，傍晚窗户一扇扇亮起来。</p>
 <section id="city-list-box" hidden><div class="eyebrow">我的城市</div><ul class="slots" id="city-list" aria-label="我的城市"></ul><p class="note soft" id="persist-note" hidden></p></section>
 <label class="row city-name-row">新城市名称 <input id="new-name" type="text" maxlength="24" placeholder="给城市起个名字" autocomplete="off"></label>
 <div class="row preset-row" role="radiogroup" aria-label="新城市玩法"><span>玩法</span><label class="preset"><input type="radio" name="new-mode" value="build" checked>经营<small>¥20,000 起步</small></label><label class="preset"><input type="radio" name="new-mode" value="free">自由建造<small>资金不限</small></label><label class="preset"><input type="radio" name="new-mode" value="challenge">挑战<small>五张图</small></label></div>
 <div class="row preset-row challenge-row" id="challenge-row" role="radiogroup" aria-label="挑战地图" hidden><span>地图</span>${CHALLENGES.map((c,i)=>`<label class="preset"><input type="radio" name="new-challenge" value="${c.id}"${i===0?' checked':''}>${c.name}</label>`).join('')}</div>
 <p class="note challenge-line" id="challenge-line" hidden></p>
 <div class="row preset-row" id="preset-row" role="radiogroup" aria-label="新城市地形"><span>地形</span>${(['plain','valley','bay'] as const).map((k,i)=>`<label class="preset"><input type="radio" name="new-preset" value="${k}"${i===0?' checked':''}>${PRESET_LABEL[k]}<small>${PRESET_HINT[k]}</small></label>`).join('')}</div>
 <div class="choices"><button id="start-guided" class="btn primary">从一片空地开始 <small>带新手引导</small></button><button id="start-demo" class="btn">先逛逛银杏街区 <small>已经建好的示例</small></button></div></dialog>
 <dialog id="event-dialog"><small class="eyebrow">城市小事</small><h2 id="event-title"></h2><p id="event-body"></p><p id="event-place" class="event-place"></p><div class="choices" id="event-choices"></div></dialog>
 <aside id="wish-list" class="wish-pop" aria-label="居民心愿" hidden><small class="eyebrow">居民心愿</small><ul id="wish-items" class="wish-items"></ul></aside>
 <dialog id="industry-dialog" class="industry-dialog" aria-labelledby="industry-title"><button type="button" class="icon-btn close" id="industry-close" aria-label="关闭">✕</button><h2 id="industry-title">产业</h2><div class="ind-legend" aria-label="流量图图例"><span><i class="ind-key local"></i>城里产</span><span><i class="ind-key outside"></i>城外</span><span><i class="ind-key gap"></i>没买到</span></div><div id="industry-rows" class="ind-rows"></div></dialog>
 <dialog id="service-dialog" class="service-dialog" aria-labelledby="service-title"><button type="button" class="icon-btn close" id="service-close" aria-label="关闭">✕</button><small class="eyebrow">公共服务</small><h2 id="service-title">设施预算与覆盖</h2><p class="ind-sub">各项服务的预算只影响该项覆盖与维护费；点「最缺」定位到最需要的街区。</p><div id="service-rows" class="svc-rows"></div></dialog>
 <dialog id="pop-dialog" class="pop-dialog" aria-labelledby="pop-title"><button type="button" class="icon-btn close" id="pop-close" aria-label="关闭">✕</button><small class="eyebrow">人口与民生</small><h2 id="pop-title">居民生活得怎么样</h2><p id="pop-summary" class="pop-sum"></p><div class="pop-top"><div id="pop-flow" class="pop-flow"></div><div id="pop-age" class="pop-age"></div></div><div id="pop-needs" class="pop-needs"></div></dialog>
 <dialog id="ledger-dialog" class="ledger-dialog" aria-labelledby="ledger-title"><button type="button" class="icon-btn close" id="ledger-close" aria-label="关闭">✕</button><small class="eyebrow">财政账本</small><h2 id="ledger-title">收支明细与资金预测</h2><p id="ledger-change" class="ledger-change"></p><section id="ledger-cards" class="ledger-cards" aria-label="本月进行中与未来预测"></section><section id="ledger-treasury" class="ledger-treasury" aria-label="信用金库"></section><div id="ledger-sections" class="ledger-sections"></div></dialog>`;
}
