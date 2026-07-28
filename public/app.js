const state = { materials: [], campaigns: [], settings: null, activeView: 'overview' };
const labels = { overview: '内容总览', materials: '素材库', campaigns: '内容活动', review: '待审核', settings: '连接设置' };
const $ = (selector) => document.querySelector(selector);

document.addEventListener('DOMContentLoaded', async () => {
  $('#today').textContent = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'full' }).format(new Date());
  bindNavigation();
  bindForms();
  await refresh();
});

function bindNavigation() {
  document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));
  document.querySelectorAll('[data-view-link]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.viewLink)));
  document.querySelectorAll('[data-action="new-campaign"]').forEach((button) => button.addEventListener('click', () => setView('campaigns')));
}

function bindForms() {
  $('#note-form').addEventListener('submit', async (event) => { event.preventDefault(); await createMaterial('note', event.currentTarget); });
  $('#url-form').addEventListener('submit', async (event) => { event.preventDefault(); await createMaterial('url', event.currentTarget); });
  $('#upload-form').addEventListener('submit', uploadMaterial);
  $('#crawler-form').addEventListener('submit', importCrawler);
  $('#campaign-form').addEventListener('submit', createCampaign);
  $('#settings-form').addEventListener('submit', saveSettings);
  $('#publish-form').addEventListener('submit', publishCampaign);
}

async function refresh() {
  try {
    const [materials, campaigns, settings, health] = await Promise.all([api('/materials'), api('/campaigns'), api('/settings'), api('/health')]);
    state.materials = materials.materials;
    state.campaigns = campaigns.campaigns;
    state.settings = settings;
    $('#health-status').textContent = health.ok ? '工作区已连接' : '连接异常';
    render();
  } catch (error) { toast(error.message, true); $('#health-status').textContent = '无法连接'; }
}

function render() {
  renderOverview(); renderMaterials(); renderCampaigns(); renderReview(); renderSettings();
}

function renderOverview() {
  const review = state.campaigns.filter((item) => item.status === 'review').length;
  const published = state.campaigns.filter((item) => item.status === 'published').length;
  $('#metrics').innerHTML = [
    ['素材总数', state.materials.length, '自有素材与趋势参考'],
    ['内容活动', state.campaigns.length, '跨市场内容计划'],
    ['等待审核', review, review ? '需要你的确认' : '暂无待审核内容'],
    ['已发布', published, '已生成发布回执']
  ].map(([label, value, hint]) => `<article class="metric"><p>${label}</p><strong>${value}</strong><span class="up">${escapeHtml(hint)}</span></article>`).join('');
  const recent = state.campaigns.slice(-4).reverse();
  $('#recent-campaigns').innerHTML = recent.length ? recent.map(campaignRow).join('') : empty('还没有活动。先从产品素材开始。');
  const next = state.campaigns.find((item) => item.status === 'review');
  $('#next-step').innerHTML = next ? `<strong>${escapeHtml(next.title)} 等待审核</strong><p>查看脚本和各语言版本，确认后才会进入发布。</p><button class="secondary" data-review="${next.id}">去审核</button>` : `<strong>创建第一条内容活动</strong><p>选择素材与目标市场，SailForge 将生成可审核的多语言草稿。</p><button class="secondary" data-view-link="campaigns">开始创建</button>`;
  bindDynamicActions();
}

function renderMaterials() {
  $('#material-count').textContent = `${state.materials.length} 项`;
  $('#materials-list').innerHTML = state.materials.length ? state.materials.slice().reverse().map((item) => `<div class="material-row"><div class="kind-icon">${kindIcon(item.kind)}</div><div class="row-copy"><div class="row-title">${escapeHtml(item.title)}</div><div class="row-meta">${escapeHtml(item.locale || '未指定语言')} · ${escapeHtml(item.kind)} · <span class="rights">${escapeHtml(item.rights?.status || 'needs_review')}</span></div></div>${item.sourceUrl ? `<a class="text-button" href="${escapeAttr(item.sourceUrl)}" target="_blank" rel="noreferrer">来源 ↗</a>` : ''}</div>`).join('') : empty('素材库还是空的。添加产品信息、链接或文件。');
}

function renderCampaigns() {
  $('#material-picker').innerHTML = state.materials.length ? state.materials.map((item) => `<label class="check-chip"><input type="checkbox" name="materialIds" value="${escapeAttr(item.id)}">${escapeHtml(item.title)}</label>`).join('') : '<span class="row-meta">请先到素材库添加至少一项内容。</span>';
  $('#campaigns-list').innerHTML = state.campaigns.length ? state.campaigns.slice().reverse().map(campaignRow).join('') : empty('还没有活动。创建后可在这里执行、审核和发布。');
  bindDynamicActions();
}

function renderReview() {
  const items = state.campaigns.filter((item) => item.status === 'review' || item.status === 'approved');
  $('#review-list').innerHTML = items.length ? items.map((campaign) => `<article class="review-card"><div class="review-top"><h3>${escapeHtml(campaign.title)}</h3><p>${escapeHtml(campaign.locales.join(' · '))}</p></div>${campaign.variants.map((variant) => `<div class="variant"><strong>${escapeHtml(variant.locale)} · ${escapeHtml(variant.hook)}</strong><p>${escapeHtml(variant.script)}</p><p>${escapeHtml(variant.caption)} ${variant.hashtags.map(escapeHtml).join(' ')}</p></div>`).join('')}<div class="review-actions">${campaign.status === 'review' ? `<button class="primary" data-approve="${campaign.id}">审核通过</button>` : '<span class="status-pill">已审核通过</span>'}<button class="secondary" data-open-publish="${campaign.id}">发布…</button></div></article>`).join('') : empty('暂无待审核内容。');
  bindDynamicActions();
}

function renderSettings() {
  if (!state.settings) return;
  const providers = state.settings.providers;
  $('#provider-status').innerHTML = Object.entries(providers).map(([name, details]) => `<article class="provider"><strong>${providerName(name)}</strong><p class="${details.configured ? 'configured' : 'not-configured'}"><span class="status-dot ${details.configured ? 'ok' : ''}"></span>${details.configured ? '已在服务器配置' : '未配置'}</p>${name === 'postiz' ? `<p>默认：${details.dryRun ? '草稿演练' : '真实发布'}</p>` : ''}</article>`).join('');
  $('#settings-form [name="defaultMarkets"]').value = (state.settings.settings.defaultMarkets || []).join(', ');
}

function campaignRow(campaign) {
  const actions = campaign.status === 'draft' || campaign.status === 'failed' ? `<button class="secondary" data-run="${campaign.id}">生成草稿</button>` : campaign.status === 'review' ? `<button class="secondary" data-review="${campaign.id}">去审核</button>` : campaign.status === 'approved' ? `<button class="secondary" data-open-publish="${campaign.id}">发布…</button>` : '';
  return `<div class="campaign-row"><div><div class="row-title">${escapeHtml(campaign.title)}</div><div class="row-meta">${escapeHtml(campaign.locales.join(' · '))} · ${campaign.variants.length} 个版本${campaign.failure ? ` · ${escapeHtml(campaign.failure.message)}` : ''}</div></div><div class="row-actions"><span class="campaign-state state-${escapeAttr(campaign.status)}">${statusName(campaign.status)}</span>${actions}</div></div>`;
}

function bindDynamicActions() {
  document.querySelectorAll('[data-run]').forEach((button) => button.onclick = () => runCampaign(button.dataset.run));
  document.querySelectorAll('[data-review]').forEach((button) => button.onclick = () => setView('review'));
  document.querySelectorAll('[data-approve]').forEach((button) => button.onclick = () => approveCampaign(button.dataset.approve));
  document.querySelectorAll('[data-open-publish]').forEach((button) => button.onclick = () => openPublish(button.dataset.openPublish));
  document.querySelectorAll('[data-view-link]').forEach((button) => button.onclick = () => setView(button.dataset.viewLink));
}

function setView(view) {
  state.activeView = view;
  document.querySelectorAll('.view').forEach((element) => element.classList.toggle('active', element.id === `${view}-view`));
  document.querySelectorAll('.nav-item').forEach((element) => element.classList.toggle('active', element.dataset.view === view));
  $('#page-title').textContent = labels[view];
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function createMaterial(kind, form) {
  const data = Object.fromEntries(new FormData(form)); data.kind = kind;
  await api('/materials', { method: 'POST', body: JSON.stringify(data) }); form.reset(); toast('素材已添加'); await refresh();
}

async function uploadMaterial(event) {
  event.preventDefault(); const form = event.currentTarget; const file = form.file.files[0]; if (!file) return;
  await api(`/materials/upload?name=${encodeURIComponent(file.name)}&locale=${encodeURIComponent(form.locale.value)}`, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file }); form.reset(); toast('文件已上传'); await refresh();
}

async function importCrawler(event) {
  event.preventDefault(); const form = event.currentTarget; let value;
  try { value = JSON.parse(form.json.value); } catch { return toast('请输入有效的 JSON', true); }
  const response = await api('/import/mediacrawler', { method: 'POST', body: JSON.stringify(value) }); form.reset(); toast(`已导入 ${response.result.imported} 条线索`); await refresh();
}

async function createCampaign(event) {
  event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
  const body = { title: data.get('title'), topic: data.get('topic'), productFacts: String(data.get('facts')).split('\n').map((x) => x.trim()).filter(Boolean), locales: String(data.get('locales')).split(',').map((x) => x.trim()).filter(Boolean), materialIds: data.getAll('materialIds'), ttsProvider: data.get('ttsProvider') };
  await api('/campaigns', { method: 'POST', body: JSON.stringify(body) }); form.reset(); toast('活动已创建'); await refresh();
}

async function runCampaign(id) { await action(`/campaigns/${id}/run`, '正在生成内容…', '草稿已生成，等待审核'); }
async function approveCampaign(id) { await action(`/campaigns/${id}/approve`, '正在记录审核…', '活动已审核通过', { reviewer: 'Workspace reviewer' }); }
async function action(route, pending, done, body = {}) { try { toast(pending); await api(route, { method: 'POST', body: JSON.stringify(body) }); toast(done); await refresh(); } catch (error) { toast(error.message, true); } }

function openPublish(id) { const campaign = state.campaigns.find((item) => item.id === id); if (!campaign) return; const dialog = $('#publish-dialog'); $('#publish-campaign-name').textContent = campaign.title; $('#publish-form [name="campaignId"]').value = id; dialog.showModal(); }
async function publishCampaign(event) { event.preventDefault(); const form = event.currentTarget; const data = new FormData(form); const date = data.get('date'); try { await api(`/campaigns/${data.get('campaignId')}/publish`, { method: 'POST', body: JSON.stringify({ type: data.get('type'), date: date ? new Date(date).toISOString() : undefined, targets: [{ platform: data.get('platform'), integrationId: data.get('integrationId') }] }) }); $('#publish-dialog').close(); toast('已创建发布回执'); await refresh(); } catch (error) { toast(error.message, true); } }
async function saveSettings(event) { event.preventDefault(); const data = new FormData(event.currentTarget); await api('/settings', { method: 'PUT', body: JSON.stringify({ defaultMarkets: String(data.get('defaultMarkets')).split(',').map((x) => x.trim()).filter(Boolean) }) }); toast('默认值已保存'); await refresh(); }

async function api(route, options = {}) { const response = await fetch(`/api${route}`, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options }); const data = await response.json(); if (!response.ok) throw new Error(data.error?.message || '请求失败'); return data; }
function toast(message, isError = false) { const element = $('#toast'); element.textContent = message; element.style.background = isError ? '#a83e48' : '#142342'; element.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => element.classList.remove('show'), 2600); }
function empty(message) { return `<div class="empty">${escapeHtml(message)}</div>`; }
function kindIcon(kind) { return ({ note: '≡', url: '↗', upload: '↑', mediacrawler: '⌁' })[kind] || '·'; }
function providerName(name) { return ({ fish: 'Fish Audio', minimax: 'MiniMax', xiaomi: '小米 MiMo', local: '本地 TTS', postiz: 'Postiz 分发' })[name] || name; }
function statusName(status) { return ({ draft: '草稿', processing: '处理中', review: '待审核', approved: '已审核', published: '已发布', failed: '可重试' })[status] || status; }
function escapeHtml(value = '') { return String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]); }
function escapeAttr(value = '') { return escapeHtml(value); }
