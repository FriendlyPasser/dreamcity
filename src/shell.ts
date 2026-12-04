import { rotationButtons } from './photoui';
// DOM chrome for the game shell: top bar, drawers, tool dock, dialogs (#30). Catalogs live in tools.ts; this file only
// builds the markup, once at boot. main.ts wires behaviour onto these ids.
import { zh, LOCALE, COLON, LANGS, pick } from './i18n';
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
import { newCityTabs, scenarioPicker, scenarioDialogMarkup } from './scenarioui';
const PRESET_HINT = { plain: zh('一整片平地'), valley: zh('一条河穿过，要架桥'), bay: zh('西南面临海'), terrace: zh('一至二阶台地与坡道') } as const;
import { TOOLS, TOOL_INFO, SPEED_GLYPH, DENSITIES, INDUSTRIES, GREENS, ICON, LAYERS, LAYER_ICON, INFO_RAIL, RAIL_LAYERS } from './tools';
import { helpParagraphs } from './hints';
import { CLEAN, CLEAN_KINDS, CULTURE, CULTURE_KINDS, NURSERY, LIBRARY, isCulture } from './neighborhood';
import { FUNDING_KEYS, FUNDING_LABELS, fundingOptions, type FundingKey } from './funding';

const FUNDING_TIPS: Partial<Record<FundingKey, string>> = { fare: zh('公交降价吸引乘客，但会少收车费、多付补贴。'), festival: zh('节日经费让庆典更热闹。'), childcare: zh('育儿补贴增加有孩子的家庭收入，也鼓励新生儿。') };
const fundingControl = (k: FundingKey) => `<label${FUNDING_TIPS[k] ? ` title="${FUNDING_TIPS[k]}"` : ''}><span>${FUNDING_LABELS[k]}</span><select data-funding="${k}">${Object.entries(fundingOptions(k)).map(([tier, { label }]) => `<option value="${tier}">${label}</option>`).join('')}</select></label>`;

// #112 step 3: sub-rates under a master tax slider, folded away by default.
const taxSplit = (k: 'r' | 'i', title: string, labels: Record<string, string>, group: 'res' | 'ind') =>
 `<details class="tax-split" id="tax-split-${k}"><summary>${title}<span id="tax-split-${k}-note"></span></summary>${Object.entries(labels).map(([sub, name]) =>
  `<label class="slider sub"><span>${name}</span><input type="range" min="0" max="${TAX_MAX}" step="1" data-tax-${group}="${sub}" aria-label="${zh`${name}税率`}"><b id="tax-${group}-${sub}"></b></label>`).join('')}</details>`;

export function mountShell(root: HTMLElement = document.querySelector<HTMLElement>('#app')!) {
 const help=helpParagraphs();
 root.innerHTML = `
 <main id="scene" aria-label="${zh`等距城市画布`}"></main>
 <header class="topbar"><div class="hud" role="group" aria-label="${zh`城市概况`}"><span id="date" class="date"></span><span id="fest" class="fest" title=""></span><span id="clock" class="clock" title="${zh`时间 · 季节 · 天气`}"></span>
 <div class="speeds seg" role="group" aria-label="${zh`游戏速度`}">${[1,2,3].map(i=>`<button data-speed="${i}" aria-pressed="${i===1}" class="${i===1?'active':''}">${SPEED_GLYPH[i]}</button>`).join('')}</div></div>
 <div class="top-actions">
 ${rotationButtons()}
 <button type="button" id="open-scenario" class="chip" aria-haspopup="dialog" aria-controls="scenario-dialog" hidden></button>
 <button id="btn-settings" class="chip" aria-pressed="false" aria-controls="drawer-settings">${zh`设置`}</button>
 <button id="sound" class="chip round" aria-label="${zh`声音`}" aria-pressed="true">♪</button><button id="help" class="chip round" aria-label="${zh`操作说明`}">?</button><button id="hide-ui" class="chip round" aria-label="${zh`隐藏界面 · H`}" title="${zh`隐藏界面 · H`}" aria-pressed="false">${ICON.eye}</button></div></header>
 <nav class="info-rail" aria-label="${zh`城市信息`}">${INFO_RAIL.map(([id,icon,label,act])=>`<button type="button" id="rail-${id}" class="info-btn" data-info="${act}" aria-label="${label}"><span class="info-icon" aria-hidden="true">${icon}</span><b id="${id}">—</b>${id==='jobs'?`<small id="tourists">${zh('岗位')}</small>`:''}<span class="info-tip">${label}</span></button>`).join('')}
 <hr class="rail-sep"><div class="rail-layers">${RAIL_LAYERS.map(([k,n])=>`<button type="button" class="info-btn layer-btn" data-info="layer:${k}" aria-pressed="false" aria-label="${zh`${n}图层`}"><span class="info-icon" aria-hidden="true">${LAYER_ICON[k]}</span><span class="info-tip">${n}</span></button>`).join('')}</div></nav>
 <div class="layer-legend" id="layer-legend" hidden>
 <b id="layer-legend-name"></b>
 <div class="layer-scale"><span id="layer-legend-low">${zh`低`}</span><i></i><span id="layer-legend-high">${zh`高`}</span><small id="layer-legend-note"></small></div>
 <div id="transit-legend" hidden></div>
 <div id="work-access-legend" hidden><div id="work-access-keys"></div><div id="work-access-status"></div></div>
 <div id="line-inspection" hidden><div id="line-inspection-detail" aria-live="polite"></div><details id="line-diagnosis"><summary>${zh('诊断详情')}</summary><ul id="line-diagnosis-details"></ul></details><button type="button" class="btn-text" id="line-inspection-close">${zh('关闭线路覆盖')}</button></div>
 <div class="layer-actions"><label for="layer-picker">${zh`切换图层`}</label><select id="layer-picker">${LAYERS.filter(([k])=>k!=='none').map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select>
 <button type="button" id="layer-return">${zh`返回普通地图`}</button></div></div>
 <aside id="drawer-finance" class="drawer" hidden aria-label="${zh`财政`}"><div class="panel-body"><div class="panel-title">${zh`财政 · 税率与预算`}</div><button type="button" class="icon-btn close" data-close-drawer aria-label="${zh`关闭`}">✕</button>
 <details class="funding-box" id="funding-policies">
 <summary title="${zh`各笔支出月底入账`}">${zh`补贴与经费`}</summary>
 <p class="note" id="funding-status" hidden title="${zh`财政紧缩中：公交恢复原价，补贴与经费暂停。`}">${zh`⚠ 紧缩中 · 暂停`}</p>
 ${FUNDING_KEYS.slice(0, 2).map(fundingControl).join('')}
 <fieldset><legend title="${zh`按岗位补一点钱，帮助招满；不超过该产业的税额。`}">${zh`产业补贴`}</legend>
 ${FUNDING_KEYS.slice(2, -1).map(fundingControl).join('')}</fieldset>
 ${fundingControl('childcare')}
 </details>
 ${(['r','c','i'] as const).map((k,i)=>`<label class="slider"><span>${[zh('住宅税'),zh('商业税'),zh('工业税')][i]}</span><input type="range" min="0" max="${TAX_MAX}" step="1" data-tax="${k}"><b id="tax-${k}"></b></label>${k==='r'?taxSplit('r',zh('按富裕程度细分'),RES_TAX,'res'):k==='i'?taxSplit('i',zh('按产业细分'),IND_TAX,'ind'):''}`).join('')}
 ${SERVICE_KINDS.map(k=>`<label class="slider"><span>${zh`${SVC_NAME[k]}预算`}</span><input type="range" min="50" max="150" step="10" data-budget="${k}"><b id="budget-${k}"></b></label>`).join('')}
 <div class="drawer-links"><button type="button" id="open-ledger" class="btn-text drawer-link">${zh`账本明细与预测 →`}</button><button type="button" id="open-services" class="btn-text drawer-link">${zh`服务详情与覆盖 →`}</button></div>
 <div id="treasury-box" class="treasury-box" hidden><span id="treasury-sum"></span><button type="button" id="open-treasury" class="btn-text drawer-link">${zh`信用金库 ›`}</button></div>
 <section id="installment-plans" hidden aria-label="${zh`待付工程分期`}"><b>${zh`慢慢付，也记得住`}</b><ul id="installment-list"></ul></section>
 <div class="ledger" id="ledger"></div>
 <details class="trends-box" id="trends"><summary>${zh`月度趋势`}</summary><div class="trend-span" role="group" aria-label="${zh`趋势时间范围`}"><button type="button" data-trend-span="12" aria-pressed="true">${zh`近 1 年`}</button><button type="button" data-trend-span="36" aria-pressed="false">${zh`近 3 年`}</button></div><div id="trend-body"></div></details></div></aside>
 <aside id="drawer-settings" class="drawer" hidden aria-label="${zh`存档与设置`}"><div class="panel-body"><div class="panel-title">${zh`存档与设置`}</div><button type="button" class="icon-btn close" data-close-drawer aria-label="${zh`关闭`}">✕</button>
 <label class="row city-name-row">${zh`城市名称`} <input id="city-name" type="text" maxlength="24" placeholder="${zh`未命名街区`}" autocomplete="off"></label>
 <label class="row lang-row">${zh`语言`} <select id="lang">${LANGS.map(l=>`<option value="${l.id}" lang="${l.tag}">${l.label}</option>`).join('')}</select></label>
 <div class="row"><button id="cities" class="btn-text">${zh`☰ 我的城市 · 新城市`}</button><button id="expand-open" class="btn-text" title="${zh`查看和购买相邻的地块`}">${zh`⊞ 扩张地图`}</button><button id="go-free" class="btn-text" title="${zh`资金不限、设施全部解锁、整张地图开放；转了就不能再转回`}">${zh`∞ 转为自由建造`}</button></div>
 <p class="note" id="expand-note"></p>
 <p class="note challenge-note" id="challenge-note" hidden></p>
 <div id="challenge-share" hidden>
  <div class="row challenge-code-row"><input id="challenge-share-code" type="text" readonly aria-label="${zh('挑战开局分享码')}"><button type="button" class="btn-text" id="copy-challenge-code">${zh('复制挑战码')}</button></div>
  <p class="note" id="challenge-share-status" role="status"></p>
 </div>
 <p class="note" id="save-note" title="${zh`城市会自动保存：每月底、改名、切换城市和离开页面时。`}">${zh`✓ 自动保存`}</p>
 <div class="row"><button id="export" class="btn-text" title="${zh`把当前城市导出为文件；换电脑时在新电脑「导入」`}">${zh`⇪ 导出`}</button><button id="import" class="btn-text" title="${zh`从文件导入，作为一座新城市加入列表`}">${zh`⇫ 导入`}</button><button id="shot" class="btn-text" title="${zh`拍照模式：挑时刻、季节、天气和画幅，存成明信片`}">${zh`⎙ 拍照`}</button></div>
 <label class="row export-album" title="${zh`照片会让文件变大一些（每张几十 KB）`}"><input type="checkbox" id="export-album"> ${zh`导出时带上成长相册`}</label>
 <input type="file" id="import-file" accept=".json,application/json" hidden>
 <div class="row"><button id="grid" class="btn-text" aria-pressed="false">${zh`▦ 网格`}</button><button id="reset" class="btn-text">${zh`◎ 回到中心`}</button></div>
 <div class="row"><button id="daynight" class="btn-text" aria-pressed="true">${zh`☾ 昼夜交替`}</button><button id="guide-again" class="btn-text">${zh`✎ 新手引导`}</button><button id="hints-again" class="btn-text" title="${zh`重置已看过的城市提示`}">${zh`💡 重置提示`}</button></div>
 <label class="slider"><span>${zh`总音量`}</span><input type="range" min="0" max="100" step="5" id="volume"><b id="volume-v" aria-hidden="true"></b></label>
 <label class="slider"><span>${zh`音乐`}</span><input type="range" min="0" max="100" step="5" id="music-volume"><b id="music-volume-v" aria-hidden="true"></b></label>
 <label class="slider"><span>${zh`音效`}</span><input type="range" min="0" max="100" step="5" id="effects-volume"><b id="effects-volume-v" aria-hidden="true"></b></label></div></aside>
 <div id="debug-panel" hidden><div class="eyebrow">${zh`调试 · F3 关闭`}</div><p id="perf">${zh`正在测量…`}</p><button id="stress" class="btn-text">${zh`载入密集测试城`}</button></div>
 <section id="guide" hidden aria-live="polite"><div class="guide-head"><span id="guide-step"></span><button id="guide-skip" class="btn-text" aria-label="${zh`跳过引导`}">${zh`跳过`}</button></div><b id="guide-title"></b><p id="guide-body" tabindex="0"></p><div class="guide-foot" id="guide-actions" hidden><button id="guide-go" type="button" class="btn-text">${zh`带我去 ›`}</button></div></section>
 <div id="expand-bar" hidden role="status"><span id="expand-text"></span><button type="button" id="expand-done" class="btn-text">${zh`完成`}</button></div>
 <div id="banner" role="status" hidden><small>${zh`里程碑`}</small><b id="banner-name"></b><span id="banner-line"></span><em id="banner-reward"></em><small id="banner-skip" hidden>${zh`点一下或按任意键跳过`}</small></div>
 <div class="notices"><div id="toast" role="status" hidden></div><div id="alerts" class="alerts" hidden aria-live="polite"></div></div>
 <div class="dock">
 <section class="tool-context" aria-label="${zh`当前工具`}"><div id="tool-context-head" class="tool-context-head"><b id="tool-name">${TOOL_INFO.select.label}</b><span id="tool-hint">${TOOL_INFO.select.hint}</span></div>
 <div id="follow-card" hidden><div role="status"><span>${zh('跟拍漫游')}</span> <b></b></div><button type="button" class="btn-text">${zh('退出跟拍')} <kbd>Esc</kbd></button></div>
 <label id="installment-option" hidden><input id="installment-toggle" type="checkbox"> <span id="installment-price"></span></label>
 <div class="services densities" id="densities" hidden>${DENSITIES.map(([z,n,d])=>`<button class="tile" data-density="${z}" aria-pressed="false"><b><i class="swatch z${z}"></i>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="services densities roadlevels" id="roadlevels" hidden>${ROAD_ORDER.map(l=>`<button class="tile" data-road-level="${l}" aria-pressed="false"><b><i class="swatch road${l}"></i>${ROAD_LEVELS[l].name}</b><span>${zh`${ROAD_LEVELS[l].short} · ¥${ROAD_LEVELS[l].cost}/格`}</span></button>`).join('')}</div>
 <div class="services densities greens" id="greens" hidden>${GREENS.map(([v,n,d])=>`<button class="tile" data-green="${v}" aria-pressed="false"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="services densities industries" id="industries" hidden>${INDUSTRIES.map(([z,n,d])=>`<button class="tile" data-industry="${z}" aria-pressed="false"><b><i class="swatch z${z}"></i>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="transit-box" id="transit" hidden><button id="underground" class="btn-text underground-toggle" aria-pressed="false" title="${zh`地下视图 · U`}">${zh`◉ 地下视图`} <kbd>U</kbd></button><div class="services densities transitmodes">${([['stop',zh('建站'),zh`路边一格 · ¥${TRANSIT.stopCost} · 月 ¥${TRANSIT.stopUpkeep}`],['line',zh('线路'),zh('依次点站 · 再点开通')],['ferry',zh('渡轮线路'),zh('依次点客运码头 · 再点开通')],['lane',zh('专用道'),zh`拖过大道 · ¥${LANE_COST}/格`],['tramstop',zh('电车站'),zh`轨道旁一格 · ¥${MODES.tram.stopCost}`],['track',zh('铺轨'),zh`拖过街道 / 大道 / 步行商店街 · ¥${TRACK.cost}/格`],['metrostation',zh('地铁站'),zh`2×2 · 临街 · 隧道上方 · ¥${MODES.metro.stopCost}`],['tunnel',zh('隧道'),zh`拖动 · ¥${TUNNEL.cost}/格`]] as const).map(([k,n,d])=>`<button class="tile" data-transit="${k}" aria-pressed="false"><b>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="line-draft" id="line-draft" hidden><span id="line-draft-text"></span><button type="button" id="line-save" class="btn-text">${zh`开通`}</button><button type="button" id="line-cancel" class="btn-text">${zh`取消`}</button></div>
 <ul class="line-list" id="line-list" aria-label="${zh`公交线路`}"></ul></div>
 <div class="services" id="services" hidden><div class="svc-groups" role="group" aria-label="${zh`公共设施类别`}">${([['services',zh('公共服务')],['culture',zh('文化')],['energy',zh('清洁能源')],['garbage',zh('垃圾')]] as const).map(([k,label],i)=>`<button type="button" class="tile${i?'':' active'}" data-facility-group="${k}" aria-pressed="${!i}"><b>${label}</b></button>`).join('')}</div>
 <div class="svc-size" hidden role="group" aria-label="${zh`设施规模`}"><button type="button" class="tile active" data-size="small" aria-pressed="true"><b>${zh`标准`}</b></button><button type="button" class="tile" data-size="large" aria-pressed="false"><b>${zh`大型 · 客运`}</b></button></div>${SERVICE_KINDS.filter(k=>k!=='garbage').flatMap(k=>k==='school'?[k,'nursery' as const,'library' as const]:[k]).map(k=>{const f=k==='library'?LIBRARY:k==='nursery'?NURSERY:SERVICES[k];return `<button class="tile" data-service="${k}" title="${f.desc}" aria-pressed="false"><b>${f.label}</b><span>${zh`¥${f.cost.toLocaleString(LOCALE)} · 月 ¥${f.upkeep}`}</span></button>`;}).join('')}${LARGE_KINDS.map(k=>`<button class="tile large" hidden data-service="${k}" title="${LARGE[k].desc}" aria-pressed="false"><b>${LARGE[k].label}</b><span>${zh`¥${LARGE[k].cost.toLocaleString(LOCALE)} · 月 ¥${LARGE[k].upkeep}`}</span></button>`).join('')}${LANDMARK_KINDS.map(k=>`<button class="tile landmark" data-service="${k}" title="${LANDMARKS[k].desc}" aria-pressed="false"><b>${LANDMARKS[k].label}</b><span>¥${LANDMARKS[k].cost.toLocaleString(LOCALE)} · 3×3</span></button>`).join('')}${(Object.keys(PASSENGER_SITES) as (keyof typeof PASSENGER_SITES)[]).map(k=>`<button class="tile passenger" hidden data-service="${k}" title="${PASSENGER_SITES[k].desc}" aria-pressed="false"><b>${PASSENGER_SITES[k].label}</b><span>${zh`¥${PASSENGER_SITES[k].cost.toLocaleString(LOCALE)} · 月 ¥${PASSENGER_SITES[k].upkeep}`}</span></button>`).join('')}${FREIGHT_KINDS.map(k=>`<button class="tile freight" hidden data-service="${k}" title="${FREIGHT_SITES[k].desc}" aria-pressed="false"><b>${FREIGHT_SITES[k].label}</b><span>${zh`¥${FREIGHT_SITES[k].cost.toLocaleString(LOCALE)} · 月 ¥${FREIGHT_SITES[k].upkeep}`}</span></button>`).join('')}
 <button class="tile large" hidden data-service="university" title="${UNIVERSITY.desc}" aria-pressed="false"><b>${zh`大学`}</b><span></span></button>
 ${WASTE_KINDS.map(k=>`<button class="tile" hidden data-service="${k}" title="${WASTE[k].desc}" aria-pressed="false"><b>${WASTE[k].label}</b><span>${zh`¥${WASTE[k].cost.toLocaleString(LOCALE)} · 月 ¥${WASTE[k].upkeep}`}</span></button>`).join('')}
 ${[...CULTURE_KINDS, ...CLEAN_KINDS].map(k=>{ const f=isCulture(k)?CULTURE[k]:CLEAN[k];return `<button class="tile" hidden data-service="${k}" title="${f.desc}" aria-pressed="false"><b>${f.label}</b><span></span></button>`;}).join('')}</div></section>
 <div class="dock-row"><div class="dock-left"><section class="city-box" aria-label="${zh`居民与城市进度`}"><div class="city-pop"><span class="info-icon" aria-hidden="true">${ICON.people}</span><b id="pop">0</b><small>${zh`居民`}</small></div><div class="milestone"><div class="ms-head"><b id="ms-name"></b><span id="ms-count"></span></div><div class="meter"><i id="ms-fill"></i></div><small id="ms-next"></small></div></section><section class="demand-box" aria-label="${zh`城市需求`}"><div class="eyebrow">${zh`城市需求`}</div><div class="demand">${[pick('住宅','Homes'),pick('商业','Shops'),pick('工业','Industry')].map((n,i)=>`<div class="bar" data-z="${i+1}" tabindex="0"><span>${n}</span><div class="meter axis"><i id="d${i}"></i></div></div>`).join('')}</div></section></div>
 <nav class="toolbar" aria-label="${zh`建造工具`}"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div><div class="auto-build-controls"><button type="button" id="auto-build" aria-pressed="false" aria-describedby="auto-build-note">${zh`自动建设`}</button><select id="auto-build-strategy" aria-label="${zh('自动建设策略')}" title="${zh('自动建设策略')}"><option value="standard">${zh('标准混建')}</option><option value="green">${zh('留绿建园')}</option><option value="low-medium">${zh('优先中低密')}</option></select><button type="button" id="auto-build-note" aria-live="polite" aria-expanded="false" hidden></button></div></nav>
 <button type="button" id="hud-money" class="money-box" title="${zh`点击查看税收财政`}" aria-controls="drawer-finance"><span class="eyebrow">${zh`资金`}</span><b id="money">0</b><small>${zh`税收 · 财政 ›`}</small></button></div></div>
 <div id="cost-tag" hidden></div>
 <div id="demand-tip" class="demand-tip" hidden role="tooltip"></div>
 <aside id="building-card" hidden aria-live="polite"><div class="panel-body"><button type="button" id="card-close" class="icon-btn close" aria-label="${zh`关闭`}">✕</button><div id="card-body"></div></div></aside>
 <dialog id="confirm-dialog"><h2 id="confirm-title">${zh`确认`}</h2><p id="confirm-body"></p><div class="choices" id="confirm-choices"></div></dialog>
 <dialog id="help-dialog"><h2>${zh`欢迎来到梦城`}</h2><p>${help.lead}</p>${help.items.map(x=>`<p><strong>${x.title}</strong>${COLON}${x.body}</p>`).join('')}<p>${help.foot}</p><button id="close-help" class="btn primary">${zh`开始建造`}</button></dialog>
 <dialog id="welcome" aria-labelledby="welcome-title"><button type="button" id="welcome-close" class="icon-btn close" aria-label="${zh`关闭`}" hidden>✕</button><h2 id="welcome-title">${zh`欢迎来到梦城`}</h2><p id="welcome-intro">${zh`一座慢慢长大的小城：铺路、划区、建公共设施，居民会自己搬来。秋天银杏会变黄，傍晚窗户一扇扇亮起来。`}</p>
 <section id="city-list-box" hidden><div class="eyebrow">${zh`我的城市`}</div><ul class="slots" id="city-list" aria-label="${zh`我的城市`}"></ul><p class="note soft" id="persist-note" hidden></p></section>
 <p class="note spaced" id="city-error" role="alert" hidden></p>
 <label class="row city-name-row">${zh`新城市名称`} <input id="new-name" type="text" maxlength="24" placeholder="${zh`给城市起个名字`}" autocomplete="off"></label>
 ${newCityTabs()}
 <div id="regular-start" role="tabpanel" aria-labelledby="regular-tab">
 <div class="row preset-row" role="radiogroup" aria-label="${zh`新城市玩法`}"><span>${zh`玩法`}</span><label class="preset"><input type="radio" name="new-mode" value="build" checked>${zh`经营`}<small>${zh`¥20,000 起步`}</small></label><label class="preset"><input type="radio" name="new-mode" value="free">${zh`自由建造`}<small>${zh`资金不限`}</small></label><label class="preset"><input type="radio" name="new-mode" value="challenge">${zh`挑战`}<small>${zh`五张图`}</small></label></div>
 <div class="row preset-row challenge-row" id="challenge-row" role="radiogroup" aria-label="${zh`挑战地图`}" hidden><span>${zh`地图`}</span>${CHALLENGES.map((c,i)=>`<label class="preset"><input type="radio" name="new-challenge" value="${c.id}"${i===0?' checked':''}>${c.name}</label>`).join('')}</div>
 <p class="note challenge-line" id="challenge-line" hidden></p>
 <div id="challenge-redeem" hidden>
  <div class="row challenge-code-row"><input id="challenge-code" type="text" aria-label="${zh('挑战开局分享码')}" placeholder="${zh('粘贴挑战码')}" autocomplete="off" spellcheck="false" aria-describedby="challenge-code-status"><button type="button" class="btn-text" id="use-challenge-code">${zh('使用挑战码')}</button></div>
  <p class="note" id="challenge-code-status" role="status"></p>
 </div>
 <div class="row preset-row" id="preset-row" role="radiogroup" aria-label="${zh`新城市地形`}"><span>${zh`地形`}</span>${(['plain','valley','bay','terrace'] as const).map((k,i)=>`<label class="preset"><input type="radio" name="new-preset" value="${k}"${i===0?' checked':''}>${PRESET_LABEL[k]}<small>${PRESET_HINT[k]}</small></label>`).join('')}</div>
 <div class="choices"><button id="start-guided" class="btn primary">${zh`从一片空地开始`} <small>${zh`带新手引导`}</small></button><button id="start-demo" class="btn">${zh`先逛逛银杏街区`} <small>${zh`已经建好的示例`}</small></button></div></div>
 ${scenarioPicker()}</dialog>
 ${scenarioDialogMarkup()}
 <dialog id="event-dialog"><small class="eyebrow">${zh`城市小事`}</small><h2 id="event-title"></h2><p id="event-body"></p><p id="event-place" class="event-place"></p><div class="choices" id="event-choices"></div></dialog>
 <dialog id="industry-dialog" class="industry-dialog" aria-labelledby="industry-title"><button type="button" class="icon-btn close" id="industry-close" aria-label="${zh`关闭`}">✕</button><h2 id="industry-title">${zh`产业`}</h2><div class="ind-legend" aria-label="${zh`流量图图例`}"><span><i class="ind-key local"></i>${zh`城里产`}</span><span><i class="ind-key outside"></i>${zh`城外`}</span><span><i class="ind-key gap"></i>${zh`没买到`}</span></div><div id="industry-rows" class="ind-rows"></div></dialog>
 <dialog id="service-dialog" class="service-dialog" aria-labelledby="service-title"><button type="button" class="icon-btn close" id="service-close" aria-label="${zh`关闭`}">✕</button><small class="eyebrow">${zh`公共服务`}</small><h2 id="service-title">${zh`设施预算与覆盖`}</h2><p class="ind-sub">${zh`各项服务的预算只影响该项覆盖与维护费；点「最缺」定位到最需要的街区。`}</p><div id="service-rows" class="svc-rows"></div></dialog>
 <dialog id="pop-dialog" class="pop-dialog" aria-labelledby="pop-title"><button type="button" class="icon-btn close" id="pop-close" aria-label="${zh`关闭`}">✕</button><small class="eyebrow">${zh`人口与民生`}</small><h2 id="pop-title">${zh`居民生活得怎么样`}</h2><p id="pop-summary" class="pop-sum"></p><div class="pop-top"><div id="pop-flow" class="pop-flow"></div><div id="pop-age" class="pop-age"></div></div><div id="pop-needs" class="pop-needs"></div></dialog>
 <dialog id="ledger-dialog" class="ledger-dialog" aria-labelledby="ledger-title"><button type="button" class="icon-btn close" id="ledger-close" aria-label="${zh`关闭`}">✕</button><small class="eyebrow">${zh`财政账本`}</small><h2 id="ledger-title">${zh`收支明细与资金预测`}</h2><p id="ledger-change" class="ledger-change"></p><section id="ledger-cards" class="ledger-cards" aria-label="${zh`本月进行中与未来预测`}"></section><section id="ledger-treasury" class="ledger-treasury" aria-label="${zh`信用金库`}"></section><div id="ledger-sections" class="ledger-sections"></div></dialog>`;
}
