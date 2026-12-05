import {setupPaperContext} from './studio-paper-context-20261130c4.js';
import {icon} from './studio-icons-20261130c2.js';

const $ = id => document.getElementById(id);
const names = {
  search_online: ['globe', 'Search online', '联网搜索'],
  search_patents: ['book', 'Search patent references', '检索专利参考'],
  compare_structures: ['compare', 'Compare structures', '对比候选结构'],
  diagnose_design: ['chart', 'Run diagnostics', '计算像差诊断'],
  analyze_design: ['ray', 'Trace rays', '运行光线追迹'],
  design_lens: ['spark', 'Run AI optical design', '运行 AI 光学设计'],
  run_zemax: ['layers', 'Run Zemax', '运行 Zemax'],
  configure_optimization: ['tune', 'Optimize selected variables', '优化指定变量'],
  optimize_design: ['tune', 'Optimize shape', '优化曲率'],
  refocus_design: ['aperture', 'Refocus', '自动对焦'],
  get_design: ['file', 'Read prescription', '读取镜头处方'],
  list_designs: ['layers', 'Read starting designs', '读取起始结构'],
  load_design: ['file', 'Load starting design', '加载起始结构'],
  set_surface: ['tune', 'Edit surface', '编辑面参数'],
  set_targets: ['tune', 'Set design targets', '设置设计指标'],
  undo_change: ['history', 'Undo change', '撤销修改']
};

export function setupStudioShell({cloud, getLanguage, activity, agentSend}) {
  const language = () => getLanguage() === 'zh' ? 'zh' : 'en';
  const L = (en, zh) => language() === 'zh' ? zh : en;
  const read = key => {
    try { const value = JSON.parse(localStorage.getItem(key)); return Array.isArray(value) ? value : []; }
    catch { return []; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  };
  const pinKey = 'lensdesigner-research-pins-v1';
  const pastKey = 'lensdesigner-research-history-v1';
  let pins = read(pinKey).filter(row => safeUrl(row?.url)).slice(0, 30);
  let recent = read(pastKey).filter(row => typeof row?.query === 'string').slice(0, 8);
  let last = null;
  let currentQuery = 0;
  let toolCount = 0;
  let activeView = 'layout';
  const mode = $('copilot-mode');
  const papers = setupPaperContext({getLanguage,activateAsk:()=>{mode.value='ask'}});
  const toggle = $('online-search');
  try { toggle.checked = localStorage.getItem('lensdesigner-search-enabled') === 'true'; } catch {}
  toggle.addEventListener('change', () => {
    try { localStorage.setItem('lensdesigner-search-enabled', String(toggle.checked)); } catch {}
  });
  document.querySelectorAll('[data-studio-icon]').forEach(node => { node.innerHTML = icon(node.dataset.studioIcon); });
  function safeUrl(value) {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
    } catch { return null; }
  }
  function textNode(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }
  function sourceCard(row, compact = false) {
    const url = safeUrl(row.url);
    const card = document.createElement('article');
    card.className = 'research-result';
    const title = textNode('a', row.title);
    if (url) { title.href = url; title.target = '_blank'; title.rel = 'noopener noreferrer'; }
    card.append(textNode('small', [row.index ? '[' + row.index + ']' : '', row.provider, row.site, row.year].filter(Boolean).join(' · ')), title);
    if (!compact && row.excerpt) card.append(textNode('p', row.excerpt));
    if (!compact && url) {
      const exists = pins.some(p => p.url === url);
      const button = textNode('button', exists ? L('Unpin', '取消收藏') : L('Pin', '收藏'), 'research-pin');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(exists));
      button.addEventListener('click', () => {
        pins = exists ? pins.filter(p => p.url !== url) : [{...row,url}, ...pins].slice(0, 30);
        write(pinKey, pins);
        render();
      });
      card.append(button);
    }
    return card;
  }
  function render() {
    $('research-pins').replaceChildren(...pins.map(row => sourceCard(row)));
    if (!pins.length) $('research-pins').append(textNode('p', L('Pin a result to keep it here.', '收藏结果后会显示在这里。'), 'small'));
    $('export-sources').disabled = !pins.length;
    $('research-recent').replaceChildren(...recent.map(row => {
      const button = textNode('button', row.query);
      button.type = 'button';
      button.addEventListener('click', () => openSearch(row.query, row.scope));
      return button;
    }));
    const scope = $('research-scope').value;
    $('scope-note').textContent = scope === 'papers'
      ? L('Crossref · publication metadata and DOI links', 'Crossref · 论文元数据与 DOI 链接')
      : scope === 'repositories'
        ? L('GitHub · public repositories', 'GitHub · 公开代码仓库')
        : L('Public web search with sources', '公开网页搜索与来源');
    if (!last) return;
    const caption = last.mode === 'public_indexes'
      ? L('Web provider unavailable · results from public indexes', '通用网页搜索暂不可用 · 以下来自公开索引')
      : last.mode === 'web'
        ? L('Public web · Tencent Cloud', '公开网页 · 腾讯云')
        : last.mode === 'papers' ? 'Crossref' : 'GitHub';
    $('research-status').textContent = caption + ' · ' + last.results.length + ' ' + L('sources', '个来源');
    $('research-results').replaceChildren(...last.results.map(row => sourceCard(row)));
    if (last.summary) $('research-results').prepend(textNode('p', last.summary, 'research-summary'));
    if (!last.results.length) $('research-results').append(textNode('p', L('Try a more specific title or keyword.', '试试更具体的标题或关键词。'), 'small'));
  }

  async function search(query, scope = 'web') {
    if (typeof query !== 'string' || query.trim().length < 2 || query.trim().length > 250) {
      throw Error(L('Enter a query between 2 and 250 characters.', '请输入 2 到 250 个字符的搜索词。'));
    }
    const id = ++currentQuery;
    $('research-query').value = query;
    $('research-scope').value = scope;
    $('research-status').textContent = L('Searching public sources…', '正在检索公开来源…');
    $('research-submit').disabled = true;
    try {
      const app = await cloud();
      const reply = (await app.callFunction({
        name:'layr-agent', data:{action:'lens_search',query,scope,language:language()}
      })).result;
      if (!reply?.ok) throw Error(reply?.message || L('Search failed.', '搜索失败。'));
      if (id === currentQuery) {
        last = reply;
        recent = [{query:reply.query,scope}, ...recent.filter(row => row.query !== reply.query || row.scope !== scope)].slice(0, 8);
        write(pastKey, recent);
        render();
      }
      activity('Network search · ' + reply.mode + ' · ' + reply.results.length);
      return reply;
    } catch (error) {
      if (id === currentQuery) {
        last = null;
        $('research-results').replaceChildren();
        $('research-status').textContent = error.message;
      }
      throw error;
    } finally {
      if (id === currentQuery) $('research-submit').disabled = false;
    }
  }
  function go(anchor) {
    location.hash = anchor;
    $(anchor)?.scrollIntoView({ block:'start' });
  }
  function markLocation() {
    const anchor = location.hash || '#workspace';
    document.querySelectorAll('.studio-rail nav a').forEach(link => {
      if (link.hash === anchor) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    if (anchor === '#studio-activity') $('studio-activity').open = true;
  }
  window.addEventListener('hashchange', markLocation);
  markLocation();
  function openSearch(query = '', scope = 'web') {
    go('research');
    $('research-scope').value = scope;
    render();
    $('research-query').focus({preventScroll:true});
    if (query) search(query, scope).catch(() => {});
  }
  $('research-form').addEventListener('submit', event => {
    event.preventDefault();
    search($('research-query').value, $('research-scope').value).catch(() => {});
  });
  $('research-scope').addEventListener('change', render);
  $('export-sources').addEventListener('click', () => {
    const text = pins.map(row => row.title + '\n' + row.url).join('\n\n');
    const url = URL.createObjectURL(new Blob([text], {type:'text/plain;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'LensDesigner-sources.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  document.querySelectorAll('[data-search-sample]').forEach(button => button.addEventListener('click', () => {
    openSearch(button.dataset.searchSample, button.dataset.scope || 'web');
  }));

  const commands = [
    ['synthesize','aperture','Synthesize a lens','生成镜头',() => {go('optiagent-tools');document.querySelector('[data-oa-mode="synthesize"]').click()}],
    ['complete','tune','Complete a prescription','补全处方',() => {go('optiagent-tools');document.querySelector('[data-oa-mode="complete"]').click()}],
    ['focus-sweep','chart','Plot through-focus RMS','计算离焦 RMS',() => {go('optiagent-tools');document.querySelector('[data-oa-mode="focus"]').click()}],
    ['papers-team','book','Open team papers','打开团队论文',() => {location.href='team-paper.html?v=20261130c4'}],
    ['compare-papers','compare','Compare team papers with Copilot','用 AI 对比团队论文',() => {go('ai');papers.compare()}],
    ['search','globe','Search the web','搜索网页',arg => openSearch(arg)],
    ['papers','book','Search research papers','搜索论文',arg => openSearch(arg,'papers')],
    ['repos','layers','Search public repositories','搜索开源仓库',arg => openSearch(arg,'repositories')],
    ['trace','ray','Run optical analysis','运行光线追迹',() => { go('workspace'); $('analyze').click(); }],
    ['diagnose','chart','Run advanced diagnostics','运行高级分析',() => { go('copilot-workbench'); $('wb-diagnose').click(); }],
    ['optimize','tune','Configure optimization','配置优化',() => { go('copilot-workbench'); document.querySelector('[data-tab="optimize"]').click(); }],
    ['compare','compare','Compare starting designs','比较起始结构',() => { go('copilot-workbench'); document.querySelector('[data-tab="compare"]').click(); }],
    ['design','spark','Start AI optical design','开始 AI 光学设计',() => go('autodesign')],
    ['zemax','layers','Open Zemax tools','打开 Zemax 工具',() => go('zemax-cloud')],
    ['library','book','Browse lens library','浏览镜头库',() => go('library')],
    ['projects','file','Manage projects and import ZMX','管理项目与导入 ZMX',() => { go('copilot-workbench'); document.querySelector('[data-tab="versions"]').click(); }],
    ['export','export','Export project JSON','导出项目 JSON',() => $('export-project').click()]
  ];
  const dialog = $('command-menu');
  function commandMenu() {
    if (!dialog.open) dialog.showModal();
    $('command-filter').value = '';
    commandRows();
    $('command-filter').focus();
  }
  function commandRows() {
    const filter = $('command-filter').value.trim().toLowerCase().replace(/^\//,'');
    const rows = commands.filter(([key,,en,zh]) => (key + ' ' + en + ' ' + zh).toLowerCase().includes(filter));
    $('command-items').replaceChildren(...rows.map(([key, glyph, en, zh, action]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = icon(glyph);
      button.append(textNode('span', L(en,zh)), textNode('kbd', '/'+key));
      button.addEventListener('click', () => { dialog.close(); action(''); });
      return button;
    }));
  }
  function slash(message) {
    const match = /^\/([a-z-]*)(?:\s+(.*))?$/s.exec(message.trim());
    if (!match) return false;
    const command = commands.find(row => row[0] === match[1]);
    if (!command) { commandMenu(); return true; }
    command[4](match[2] || '');
    return true;
  }
  $('open-commands').addEventListener('click', commandMenu);
  $('composer-commands').addEventListener('click', commandMenu);
  $('command-filter').addEventListener('input', commandRows);
  $('command-filter').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); $('command-items').querySelector('button')?.click(); }
    if (event.key === 'ArrowDown') { event.preventDefault(); $('command-items').querySelector('button')?.focus(); }
  });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog.open) dialog.close(); else commandMenu();
    }
  });
  $('prompt').addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === '/' && !$('prompt').value) { event.preventDefault(); commandMenu(); }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) $('chat-form').requestSubmit();
  });
  function contextLabel() {
    const surface = Number($('advanced-surface').value) + 1;
    const label = activeView === 'optimization' ? L('Optimization','优化配置')
      : activeView === 'surface' ? L('Surface ','镜面 ') + 'S' + surface
        : L('Ray layout','光路图');
    $('copilot-context').textContent = label;
  }
  function selectView(view) { activeView = view; contextLabel(); }
  $('advanced-surface').addEventListener('change', () => selectView('surface'));
  $('prescription-table').addEventListener('focusin', event => {
    const index = Number(event.target.dataset.i);
    const selector = $('advanced-surface');
    if (Number.isInteger(index) && [...selector.options].some(o => Number(o.value) === index)) {
      selector.value = String(index);
      selector.dispatchEvent(new Event('change'));
    }
  });
  $('ask-layout').addEventListener('click', () => {
    selectView('layout');
    mode.value = 'ask';
    go('ai');
    agentSend(L('Use measured diagnostics to explain the main aberrations and what to adjust first.','用实测像差分析说明当前设计的主要问题，以及最先该调整哪里。'));
  });
  $('ask-surface').addEventListener('click', () => {
    selectView('surface');
    mode.value = 'ask';
    go('ai');
    agentSend(L('Explain the role of the selected surface in the current prescription and which parameters matter most.','解释当前选中镜面在这个处方里的作用，以及最需要关注的参数。'));
  });
  $('edit-surface-ai').addEventListener('click', () => {
    selectView('surface');
    mode.value = 'edit';
    go('ai');
    $('prompt').focus();
  });
  $('ask-optimization').addEventListener('click', () => {
    selectView('optimization');
    mode.value = 'ask';
    go('ai');
    agentSend(L('Inspect the current prescription and measurements. Suggest which surface variables, safe numeric bounds and merit weights I should use.','检查当前处方与实测数据，给出建议的优化面、变量、数值边界和目标权重。'));
  });
  document.querySelectorAll('[data-prompt]').forEach(button => {
    button.addEventListener('click', () => {
      mode.value = button.dataset.prompt.startsWith('Analyze') ? 'ask' : 'edit';
    }, true);
  });
  document.addEventListener('lensdesigner-language-changed', () => { contextLabel(); render(); if (dialog.open) commandRows(); });
  document.addEventListener('lensdesigner-design-changed', contextLabel);
  render();
  contextLabel();
  function toolStep(name) {
    const [glyph,en,zh] = names[name] || ['terminal',name,name];
    const node = document.createElement('div');
    node.className = 'studio-tool-step';
    node.innerHTML = icon(glyph);
    const label = textNode('span', L(en,zh));
    const state = textNode('small', L('Working…','运行中…'));
    node.append(label, state);
    $('chat').append(node);
    $('chat').scrollTop = $('chat').scrollHeight;
    return (ok, result) => {
      node.dataset.result = ok ? 'ok' : 'failed';
      state.textContent = result?.status === 'pending_review' ? L('Review needed','待确认')
        : ok ? L('Done','完成') : L('Failed','失败');
      if (name === 'search_online' && result?.results?.length) {
        const sources = document.createElement('div');
        sources.className = 'chat-sources';
        sources.append(...result.results.slice(0,5).map(row => sourceCard(row,true)));
        if (result.mode === 'public_indexes') sources.append(textNode('p', L('Public index results','公开索引结果'), 'small'));
        $('chat').append(sources);
      }
      $('chat').scrollTop = $('chat').scrollHeight;
    };
  }
  return {
    slash, toolStep,
    searchEnabled: () => toggle.checked,
    paperEvidence: papers.evidence,
    context: () => ({
      mode:mode.value, activeView,
      ...(activeView === 'surface' ? {selectedSurface:Number($('advanced-surface').value)+1} : {})
    }),
    beginTurn() { toolCount = 0; },
    async searchFromTool(args) {
      if (!toggle.checked) throw Error(L('Enable web search in the composer.', '请在输入框下方开启联网搜索。'));
      if (toolCount >= 2) throw Error(L('Two searches already ran for this turn.', '本轮已执行两次搜索。'));
      toolCount++;
      return search(args.query, args.scope);
    }
  };
}
