import {
  FACTIONS,
  REGIONS,
  POIS,
  JOURNEY_STAGES,
  LI_PER_UNIT,
  OFFSET_X,
  OFFSET_Y
} from '../data/mapData.js?v=globe1';
import { MapRenderer } from './mapRenderer.js?v=globe1';
import { MapController } from './mapController.js?v=globe1';
import { GlobeView, regionZoomToGlobeDist } from './globeView.js?v=globe2';

const poiById = new Map(POIS.map((p) => [p.id, p]));

const state = {
  mode: '3d', // '3d' 球状星舆 | '2d' 平面古卷
  autoRotate: true,
  hasFitted2D: false,
  selectedPoi: null,
  activeFaction: 'all',
  activeRegion: 'all',
  routeMode: false,
  routeStart: null,
  routeEnd: null,
  journeyOpen: false,
  activeStageId: null,
  journeyTimer: null,
  compareActive: false
};

const els = {
  globeViewport: document.getElementById('globe-viewport'),
  globeCanvas: document.getElementById('globe-canvas'),
  globeMarkersLayer: document.getElementById('globe-markers-layer'),
  viewport: document.getElementById('map-viewport'),
  stage: document.getElementById('map-stage'),
  svg: document.getElementById('map-svg'),
  markersLayer: document.getElementById('markers-layer'),
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  searchResults: document.getElementById('search-results'),
  categoryBar: document.getElementById('category-bar'),
  regionBar: document.getElementById('region-bar'),
  detailSheet: document.getElementById('detail-sheet'),
  sheetContent: document.getElementById('sheet-content'),
  sheetClose: document.getElementById('sheet-close'),
  btnModeToggle: document.getElementById('btn-mode-toggle'),
  btnAutoRotate: document.getElementById('btn-autorotate'),
  btnLayers: document.getElementById('btn-layers'),
  layersPopover: document.getElementById('layers-popover'),
  officialSlider: document.getElementById('official-slider'),
  opacityVal: document.getElementById('opacity-val'),
  btnCompare: document.getElementById('btn-compare'),
  btnLegend: document.getElementById('btn-legend'),
  legendCard: document.getElementById('legend-card'),
  legendClose: document.getElementById('legend-close'),
  btnJourney: document.getElementById('btn-journey'),
  journeyPanel: document.getElementById('journey-panel'),
  journeyStages: document.getElementById('journey-stages'),
  journeySubtitle: document.getElementById('journey-subtitle'),
  journeyPlay: document.getElementById('journey-play'),
  journeyClose: document.getElementById('journey-close'),
  btnRoute: document.getElementById('btn-route'),
  routeBanner: document.getElementById('route-banner'),
  routeBannerBody: document.getElementById('route-banner-body'),
  routeClose: document.getElementById('route-close'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnReset: document.getElementById('btn-reset'),
  scaleText: document.getElementById('scale-text'),
  zoomBadge: document.getElementById('zoom-badge')
};

// 2D 平面古卷引擎
const renderer = new MapRenderer(els.svg, els.markersLayer, handlePoiClick);
const controller = new MapController(els.viewport, els.stage, ({ zoom }) => {
  renderer.setZoom(zoom);
  if (state.mode === '2d') {
    const { text, levelText } = controller.getScaleInfo();
    els.scaleText.textContent = text;
    els.zoomBadge.textContent = state.compareActive ? '官方原图对比' : levelText;
  }
});

// 3D 球状星舆引擎
const globe = new GlobeView(els.globeViewport, els.globeCanvas, els.globeMarkersLayer, {
  onSelectPoi: handlePoiClick,
  onEmptyClick: () => {
    if (!state.routeMode) closeDetailSheet();
  },
  onCameraChange: ({ text, levelText }) => {
    if (state.mode === '3d') {
      els.scaleText.textContent = text;
      els.zoomBadge.textContent = levelText;
    }
  }
});

function init() {
  renderer.render();
  buildFactionChips();
  buildRegionBar();
  buildJourneyStages();
  bindUIEvents();

  // 默认进入 3D 球状星舆模式
  setMode('3d');
}

function setMode(nextMode, { skipAutoFit2D = false } = {}) {
  state.mode = nextMode;
  const is3D = nextMode === '3d';

  els.globeViewport.classList.toggle('hidden', !is3D);
  els.viewport.classList.toggle('hidden', is3D);
  els.btnAutoRotate.classList.toggle('hidden', !is3D);

  els.btnModeToggle.querySelector('.ctrl-icon').textContent = is3D ? '🗺' : '🌐';
  els.btnModeToggle.querySelector('.ctrl-label').textContent = is3D ? '切2D' : '切3D';
  els.btnModeToggle.title = is3D ? '切换至 2D 平面古卷与官方原图对比' : '返回 3D 球状星舆视图';

  if (is3D) {
    globe.start();
    const { text, levelText } = globe.getScaleInfo();
    els.scaleText.textContent = text;
    els.zoomBadge.textContent = levelText;
  } else {
    globe.pause();
    requestAnimationFrame(() => {
      if (!state.hasFitted2D && !skipAutoFit2D) {
        state.hasFitted2D = true;
        controller.fitWorld();
      } else {
        controller.applyTransform();
      }
      const { text, levelText } = controller.getScaleInfo();
      els.scaleText.textContent = text;
      els.zoomBadge.textContent = state.compareActive ? '官方原图对比' : levelText;
    });
  }
}

function syncHighlightedPois(idSet) {
  renderer.setHighlightedPois(idSet);
  globe.setHighlightedPois(idSet);
}

function syncSelectedPoi(poiId) {
  renderer.setSelectedPoi(poiId);
  globe.setSelectedPoi(poiId);
}

function buildFactionChips() {
  els.categoryBar.innerHTML = '';
  for (const faction of Object.values(FACTIONS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${faction.id === 'all' ? 'active' : ''}`;
    btn.dataset.faction = faction.id;
    btn.innerHTML = `<span>${faction.icon}</span><span>${faction.label}</span>`;
    btn.addEventListener('click', () => {
      state.activeFaction = faction.id;
      syncHighlightedPois(null);
      renderer.setFactionFilter(faction.id);
      globe.setFactionFilter(faction.id);
      els.categoryBar.querySelectorAll('.chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.faction === faction.id);
      });
    });
    els.categoryBar.appendChild(btn);
  }
}

function buildRegionBar() {
  els.regionBar.innerHTML = '';
  for (const region of REGIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `region-btn ${region.id === 'all' ? 'active' : ''}`;
    btn.dataset.region = region.id;
    btn.textContent = region.name;
    btn.title = region.subtitle;
    btn.addEventListener('click', () => {
      state.activeRegion = region.id;
      els.regionBar.querySelectorAll('.region-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.region === region.id);
      });
      if (state.mode === '3d') {
        if (region.id === 'all') {
          globe.resetView(true);
        } else {
          globe.flyToWorld(region.x, region.y, regionZoomToGlobeDist(region.zoom), 760);
        }
      } else {
        if (region.id === 'all') {
          controller.fitWorld();
        } else {
          controller.flyTo(region.x, region.y, region.zoom, 560);
        }
      }
    });
    els.regionBar.appendChild(btn);
  }
}

function buildJourneyStages() {
  els.journeyStages.innerHTML = '';
  for (const stage of JOURNEY_STAGES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stage-btn';
    btn.dataset.stage = stage.id;
    btn.innerHTML = `<span class="stage-dot" style="background:${stage.color}"></span><span>${stage.realm}</span>`;
    btn.addEventListener('click', () => selectJourneyStage(stage));
    els.journeyStages.appendChild(btn);
  }
}

function setOfficialOverlayPercent(pct) {
  const clamped = Math.max(0, Math.min(100, pct));
  els.officialSlider.value = String(clamped);
  els.opacityVal.textContent = `${clamped}%`;
  renderer.setOfficialOpacity(clamped / 100);
  state.compareActive = clamped >= 50;
  els.btnCompare.classList.toggle('active', state.compareActive);
  els.btnCompare.querySelector('.ctrl-label').textContent = state.compareActive ? '工笔' : '原图';

  // 开启官方 1:1 平面叠层对比时，若当前在 3D 模式则自动切至 2D 并聚焦天南大陆
  if (clamped > 0 && state.mode === '3d') {
    setMode('2d', { skipAutoFit2D: true });
    state.hasFitted2D = true;
    requestAnimationFrame(() => {
      controller.flyTo(OFFSET_X + 941, OFFSET_Y + 520, 0.62, 460);
      els.zoomBadge.textContent = `官方原图 ${clamped}%`;
    });
    return;
  }

  if (state.mode === '2d') {
    const { levelText } = controller.getScaleInfo();
    els.zoomBadge.textContent = clamped > 0 ? `官方原图 ${clamped}%` : levelText;
  }
}

function bindUIEvents() {
  // 3D 球面 ⇄ 2D 平面一键切换
  els.btnModeToggle.addEventListener('click', () => {
    setMode(state.mode === '3d' ? '2d' : '3d');
  });

  // 3D 缓慢自转开关
  els.btnAutoRotate.addEventListener('click', () => {
    state.autoRotate = !state.autoRotate;
    els.btnAutoRotate.classList.toggle('active', state.autoRotate);
    globe.setAutoRotate(state.autoRotate);
  });

  // 联想搜索
  els.searchInput.addEventListener('input', () => {
    const q = els.searchInput.value.trim();
    els.searchClear.classList.toggle('hidden', !q);
    renderSearchResults(q);
  });

  els.searchInput.addEventListener('focus', () => {
    const q = els.searchInput.value.trim();
    if (q) renderSearchResults(q);
  });

  els.searchClear.addEventListener('click', () => {
    els.searchInput.value = '';
    els.searchClear.classList.add('hidden');
    els.searchResults.classList.add('hidden');
    syncHighlightedPois(null);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.top-overlay')) {
      els.searchResults.classList.add('hidden');
    }
    if (!e.target.closest('#layers-popover') && !e.target.closest('#btn-layers')) {
      els.layersPopover.classList.add('hidden');
      els.btnLayers.classList.remove('active');
    }
  });

  els.sheetClose.addEventListener('click', closeDetailSheet);
  els.viewport.addEventListener('click', (e) => {
    if (!e.target.closest('.poi-node') && !state.routeMode) {
      closeDetailSheet();
    }
  });

  // 图层面板
  els.btnLayers.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = els.layersPopover.classList.toggle('hidden');
    els.btnLayers.classList.toggle('active', !isHidden);
  });

  els.layersPopover.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const layer = checkbox.dataset.layer;
      renderer.setLayerVisibility(layer, checkbox.checked);
      globe.setLayerVisibility(layer, checkbox.checked);
      if (layer === 'journey' && checkbox.checked) {
        renderer.renderJourneyRoutes(state.activeStageId);
        globe.renderJourneyRoutes(state.activeStageId);
      }
    });
  });

  // 官方原图 1:1 叠层对比
  els.officialSlider.addEventListener('input', () => {
    setOfficialOverlayPercent(Number(els.officialSlider.value));
  });

  els.btnCompare.addEventListener('click', () => {
    setOfficialOverlayPercent(state.compareActive ? 0 : 100);
  });

  // 古卷「总览与图例」浮卡
  els.btnLegend.addEventListener('click', () => {
    const isHidden = els.legendCard.classList.toggle('hidden');
    els.btnLegend.classList.toggle('active', !isHidden);
  });
  els.legendClose.addEventListener('click', () => {
    els.legendCard.classList.add('hidden');
    els.btnLegend.classList.remove('active');
  });

  // 足迹模式
  els.btnJourney.addEventListener('click', () => toggleJourneyPanel(!state.journeyOpen));
  els.journeyClose.addEventListener('click', () => toggleJourneyPanel(false));
  els.journeyPlay.addEventListener('click', toggleJourneyPlayback);

  // 两点测距
  els.btnRoute.addEventListener('click', () => toggleRouteMode(!state.routeMode));
  els.routeClose.addEventListener('click', () => toggleRouteMode(false));

  // 缩放与复位
  els.btnZoomIn.addEventListener('click', () => {
    if (state.mode === '3d') globe.zoomByStep(1.25);
    else controller.zoomByStep(1.38);
  });
  els.btnZoomOut.addEventListener('click', () => {
    if (state.mode === '3d') globe.zoomByStep(0.8);
    else controller.zoomByStep(0.72);
  });
  els.btnReset.addEventListener('click', () => {
    state.activeRegion = 'all';
    els.regionBar.querySelectorAll('.region-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.region === 'all');
    });
    if (state.mode === '3d') globe.resetView(true);
    else controller.fitWorld();
  });
}

function renderSearchResults(query) {
  if (!query) {
    els.searchResults.classList.add('hidden');
    return;
  }
  const q = query.toLowerCase();
  const matches = POIS.filter((p) => {
    return (
      p.name.toLowerCase().includes(q) ||
      p.factionName.toLowerCase().includes(q) ||
      p.donghua.toLowerCase().includes(q) ||
      p.summary.toLowerCase().includes(q) ||
      p.characters.some((c) => c.toLowerCase().includes(q))
    );
  }).slice(0, 12);

  if (matches.length === 0) {
    els.searchResults.innerHTML = `<div class="search-item"><div class="search-item-info"><div class="search-item-name">未找到“${query}”相关地标</div><div class="search-item-meta">可尝试搜索：落云宗、慕兰圣殿、边界古战场、坠魔谷、燕家堡、阗天城、合欢宗</div></div></div>`;
  } else {
    els.searchResults.innerHTML = matches
      .map((p) => {
        const fac = FACTIONS[p.faction] || FACTIONS.all;
        return `
          <div class="search-item" data-id="${p.id}">
            <div class="search-item-dot" style="background:${fac.color}">${fac.icon}</div>
            <div class="search-item-info">
              <div class="search-item-name">${p.name}</div>
              <div class="search-item-meta">${p.factionName} · ${p.donghua}</div>
            </div>
          </div>
        `;
      })
      .join('');

    els.searchResults.querySelectorAll('.search-item[data-id]').forEach((item) => {
      item.addEventListener('click', () => {
        const poi = poiById.get(item.dataset.id);
        if (poi) {
          els.searchResults.classList.add('hidden');
          handlePoiClick(poi);
        }
      });
    });
  }
  els.searchResults.classList.remove('hidden');
}

function handlePoiClick(poi) {
  if (state.routeMode) {
    handleRoutePick(poi);
    return;
  }

  state.selectedPoi = poi;
  syncSelectedPoi(poi.id);

  if (state.mode === '3d') {
    const curDist = globe.camera.position.length();
    const targetDist = poi.tier === 3 ? Math.min(curDist, 14.2) : Math.min(curDist, 16.5);
    globe.flyToWorld(poi.x, poi.y, targetDist, 680);
  } else {
    const targetZoom = poi.tier === 3 ? Math.max(controller.zoom, 1.85) : Math.max(controller.zoom, 1.45);
    controller.flyTo(poi.x, poi.y, targetZoom, 480);
  }
  openDetailSheet(poi);
}

function openDetailSheet(poi) {
  const fac = FACTIONS[poi.faction] || FACTIONS.all;
  const previewHtml = poi.previewImage
    ? `
      <div class="poi-preview-wrap">
        <img class="poi-preview-img" src="${poi.previewImage}" alt="${poi.name}" />
        <div class="poi-preview-cap">${poi.previewCaption || ''}</div>
      </div>
    `
    : '';

  els.sheetContent.innerHTML = `
    <div class="poi-header-tag" style="background:${fac.color}">${fac.icon} ${poi.kind} · ${fac.label}</div>
    <h2 class="poi-title">${poi.name}</h2>
    <div class="poi-region-path">📍 ${poi.factionName}</div>

    ${previewHtml}

    <div class="poi-meta-grid">
      <div class="poi-meta-card">
        <div class="poi-meta-label">对应篇章</div>
        <div class="poi-meta-val">${poi.donghua}</div>
      </div>
      <div class="poi-meta-card">
        <div class="poi-meta-label">天地灵气</div>
        <div class="poi-meta-val">${poi.aura}</div>
      </div>
      <div class="poi-meta-card">
        <div class="poi-meta-label">凶险评级</div>
        <div class="poi-meta-val">${poi.danger}</div>
      </div>
    </div>

    <p class="poi-summary">${poi.summary}</p>

    <div class="poi-section-title">舆图与剧情要点</div>
    <ul class="poi-highlights">
      ${poi.highlights.map((h) => `<li>${h}</li>`).join('')}
    </ul>

    <div class="poi-section-title">关联人物（点击高亮全部足迹地标）</div>
    <div class="char-tags">
      ${poi.characters.map((c) => `<button type="button" class="char-tag" data-char="${c}">${c}</button>`).join('')}
    </div>

    <div class="poi-actions">
      <button type="button" class="action-btn primary" id="btn-poi-route">🧭 从此地测距</button>
      <button type="button" class="action-btn" id="btn-poi-center">🎯 放大聚焦</button>
    </div>
  `;

  els.sheetContent.querySelectorAll('.char-tag').forEach((tag) => {
    tag.addEventListener('click', () => {
      const charName = tag.dataset.char;
      const related = POIS.filter((p) => p.characters.includes(charName));
      syncHighlightedPois(new Set(related.map((p) => p.id)));
      els.searchInput.value = charName;
      els.searchClear.classList.remove('hidden');
      if (state.mode === '3d') globe.resetView(true);
      else controller.fitWorld();
    });
  });

  document.getElementById('btn-poi-route').addEventListener('click', () => {
    closeDetailSheet();
    toggleRouteMode(true, poi);
  });

  document.getElementById('btn-poi-center').addEventListener('click', () => {
    if (state.mode === '3d') globe.flyToWorld(poi.x, poi.y, 13.0, 560);
    else controller.flyTo(poi.x, poi.y, 2.5, 420);
  });

  els.detailSheet.classList.remove('hidden');
}

function closeDetailSheet() {
  els.detailSheet.classList.add('hidden');
  state.selectedPoi = null;
  syncSelectedPoi(null);
}

/* ================= 韩立足迹模式 ================= */
function toggleJourneyPanel(open) {
  state.journeyOpen = open;
  els.journeyPanel.classList.toggle('hidden', !open);
  els.btnJourney.classList.toggle('active', open);

  const journeyCheckbox = els.layersPopover.querySelector('input[data-layer="journey"]');
  if (journeyCheckbox) journeyCheckbox.checked = open;
  renderer.setLayerVisibility('journey', open);
  globe.setLayerVisibility('journey', open);

  if (open) {
    closeDetailSheet();
    renderer.renderJourneyRoutes(state.activeStageId);
    globe.renderJourneyRoutes(state.activeStageId);
    if (state.mode === '3d') globe.resetView(true);
    else controller.fitWorld();
  } else {
    stopJourneyPlayback();
    state.activeStageId = null;
    syncHighlightedPois(null);
    els.journeyStages.querySelectorAll('.stage-btn').forEach((b) => b.classList.remove('active'));
  }
}

function selectJourneyStage(stage) {
  stopJourneyPlayback();
  state.activeStageId = stage.id;
  renderer.renderJourneyRoutes(stage.id);
  globe.renderJourneyRoutes(stage.id);
  syncHighlightedPois(new Set(stage.stops));
  els.journeySubtitle.textContent = `${stage.title} · ${stage.donghua}`;

  els.journeyStages.querySelectorAll('.stage-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.stage === stage.id);
  });

  const pts = stage.stops.map((id) => poiById.get(id)).filter(Boolean);
  if (pts.length) {
    const avgX = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const avgY = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    if (state.mode === '3d') {
      globe.flyToWorld(avgX, avgY, 19.2, 760);
    } else {
      controller.flyTo(avgX, avgY, 1.15, 580);
    }
  }
}

function toggleJourneyPlayback() {
  if (state.journeyTimer) {
    stopJourneyPlayback();
    return;
  }

  const allStops = [];
  for (const stage of JOURNEY_STAGES) {
    for (const id of stage.stops) {
      if (!allStops.length || allStops[allStops.length - 1].poi.id !== id) {
        const poi = poiById.get(id);
        if (poi) allStops.push({ stage, poi });
      }
    }
  }

  let idx = 0;
  els.journeyPlay.textContent = '⏸ 停止漫游';

  const visitNext = () => {
    if (idx >= allStops.length) {
      stopJourneyPlayback();
      els.journeySubtitle.textContent = '韩立人界全线足迹漫游完成：自越国五里沟终抵五龙海飞升灵界！';
      return;
    }
    const { stage, poi } = allStops[idx++];
    state.activeStageId = stage.id;
    renderer.renderJourneyRoutes(stage.id);
    globe.renderJourneyRoutes(stage.id);
    syncSelectedPoi(poi.id);
    els.journeyStages.querySelectorAll('.stage-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.stage === stage.id);
    });
    els.journeySubtitle.textContent = `[${stage.realm}] ${poi.name} — ${poi.donghua}`;
    if (state.mode === '3d') {
      globe.flyToWorld(poi.x, poi.y, 16.0, 900);
    } else {
      controller.flyTo(poi.x, poi.y, 1.65, 720);
    }
  };

  visitNext();
  state.journeyTimer = setInterval(visitNext, 2500);
}

function stopJourneyPlayback() {
  if (state.journeyTimer) {
    clearInterval(state.journeyTimer);
    state.journeyTimer = null;
  }
  els.journeyPlay.textContent = '▶ 自动漫游';
}

/* ================= 两点灵舟测距 ================= */
function toggleRouteMode(enabled, initialStart = null) {
  state.routeMode = enabled;
  state.routeStart = initialStart;
  state.routeEnd = null;
  els.btnRoute.classList.toggle('active', enabled);
  els.routeBanner.classList.toggle('hidden', !enabled);

  if (!enabled) {
    renderer.renderMeasureLine(null, null);
    globe.renderMeasureLine(null, null);
    return;
  }

  closeDetailSheet();
  renderer.renderMeasureLine(state.routeStart, null);
  globe.renderMeasureLine(state.routeStart, null);
  updateRouteBanner();
}

function handleRoutePick(poi) {
  if (!state.routeStart || (state.routeStart && state.routeEnd)) {
    state.routeStart = poi;
    state.routeEnd = null;
  } else {
    state.routeEnd = poi;
  }
  renderer.renderMeasureLine(state.routeStart, state.routeEnd);
  globe.renderMeasureLine(state.routeStart, state.routeEnd);
  updateRouteBanner();
}

function updateRouteBanner() {
  if (!state.routeStart) {
    els.routeBannerBody.innerHTML = '请依次点击地图上的<b>起点</b>与<b>终点</b>地标牌，测算直线灵距与各境界遁速耗时（3D/2D 通用）。';
    return;
  }
  if (!state.routeEnd) {
    els.routeBannerBody.innerHTML = `已选起点：<b>${state.routeStart.name}</b><br/>请继续点击<b>终点</b>地标牌。`;
    return;
  }

  const distUnits = Math.hypot(state.routeEnd.x - state.routeStart.x, state.routeEnd.y - state.routeStart.y);
  const distLi = Math.max(200, Math.round((distUnits * LI_PER_UNIT) / 100) * 100);
  const distText = distLi >= 10000 ? `${(distLi / 10000).toFixed(1)} 万里` : `${distLi} 里`;

  const daysZhuji = Math.max(0.5, distLi / 3000).toFixed(1);
  const daysJiedan = Math.max(0.2, distLi / 12000).toFixed(1);
  const hoursYuanying = Math.max(1, Math.round((distLi / 50000) * 12));

  els.routeBannerBody.innerHTML = `
    <div><b>${state.routeStart.name}</b> ➔ <b>${state.routeEnd.name}</b>（直线约 <b>${distText}</b>）</div>
    <div class="route-stat-grid">
      <div class="route-stat"><strong>约 ${daysZhuji} 日</strong><span>筑基御剑</span></div>
      <div class="route-stat"><strong>约 ${daysJiedan} 日</strong><span>结丹遁光</span></div>
      <div class="route-stat"><strong>约 ${hoursYuanying} 时辰</strong><span>元婴瞬遁</span></div>
    </div>
  `;
}

init();
