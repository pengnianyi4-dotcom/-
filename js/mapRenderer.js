import {
  OFFSET_X,
  OFFSET_Y,
  OFFICIAL_WIDTH,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  OFFICIAL_HEIGHT,
  MAPS,
  MACRO_LABELS,
  CROSS_SEA_LINKS,
  POIS,
  FACTIONS,
  JOURNEY_STAGES
} from '../data/mapData.js?v=globe1';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

export class MapRenderer {
  constructor(svgEl, markersLayerEl, onSelectPoi) {
    this.svg = svgEl;
    this.markersLayer = markersLayerEl;
    this.onSelectPoi = onSelectPoi;
    this.poiById = new Map(POIS.map((p) => [p.id, p]));
    this.markerNodes = new Map();
    this.layers = {};
    this.currentZoom = 0.62;
    this.activeFaction = 'all';
    this.selectedPoiId = null;
    this.highlightedPoiIds = null;
    this.showMarkers = true;
    this.showAllLabels = false;
    this.officialOpacity = 0;
  }

  render() {
    this.svg.setAttribute('viewBox', `0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}`);
    this.svg.setAttribute('preserveAspectRatio', 'none');
    this.svg.removeAttribute('width');
    this.svg.removeAttribute('height');
    this.svg.innerHTML = '';

    // 1. 纯净 2D 工笔青绿重彩底图（采用原生 HTML <img> 避免超大 SVG 光栅图块裁切）
    const baseImg = document.getElementById('map-base-img');
    if (baseImg) {
      baseImg.src = MAPS.gongbi;
    }

    // 2. 1:1 像素级对齐的动漫官方《天南舆图》原图对比层（百分比坐标严格锁定官方原图区域）
    const officialImg = document.getElementById('map-official-img');
    if (officialImg) {
      officialImg.src = MAPS.official;
      officialImg.style.left = `${(OFFSET_X / WORLD_WIDTH) * 100}%`;
      officialImg.style.top = `${(OFFSET_Y / WORLD_HEIGHT) * 100}%`;
      officialImg.style.width = `${(OFFICIAL_WIDTH / WORLD_WIDTH) * 100}%`;
      officialImg.style.height = `${(OFFICIAL_HEIGHT / WORLD_HEIGHT) * 100}%`;
      officialImg.style.opacity = String(this.officialOpacity);
      this.layers.officialOverlay = officialImg;
    }

    // 3. 古风卷轴微饰层（细边框 + 16向古风罗盘 + 卷轴标题牌 + 重洋示意界线）
    this.layers.ornaments = el('g', { id: 'layer-ornaments' }, this.svg);
    this.renderOrnaments(this.layers.ornaments);

    // 3b. 跨海古传送阵与鬼雾虚线航路层（默认开启，可在图层面板关闭）
    this.layers.portalLinks = el('g', { id: 'layer-portal-links' }, this.svg);
    this.renderCrossSeaLinks(this.layers.portalLinks);

    // 4. 宏观大域书法底字层（無邊海、天道盟、正道、魔道、九國盟、慕蘭草原…）
    this.layers.macroLabels = el('g', { id: 'layer-macro-labels' }, this.svg);
    for (const lb of MACRO_LABELS) {
      const txt = el(
        'text',
        {
          x: lb.x,
          y: lb.y,
          'font-size': lb.size,
          'letter-spacing': lb.spacing,
          class: `macro-label macro-${lb.kind}`
        },
        this.layers.macroLabels
      );
      txt.textContent = lb.text;
    }

    // 5. 韩立天南 & 慕兰足迹路线图层
    this.layers.journey = el('g', { id: 'layer-journey', style: 'display:none' }, this.svg);
    this.renderJourneyRoutes();

    // 6. 两点灵舟测距图层
    this.layers.measure = el('g', { id: 'layer-measure' }, this.svg);

    // 7. 清晰零错字 HTML 古风矢量标牌（国家红点 + 宗门卷牌 + 界域通道）
    this.renderMarkers();
  }

  renderOrnaments(parent) {
    // 精致古卷双线内框（呼应《天渊城全域图》）
    el(
      'rect',
      {
        x: 10,
        y: 10,
        width: WORLD_WIDTH - 20,
        height: WORLD_HEIGHT - 20,
        fill: 'none',
        stroke: '#6b4e24',
        'stroke-width': '5',
        'stroke-opacity': '0.68'
      },
      parent
    );
    el(
      'rect',
      {
        x: 20,
        y: 20,
        width: WORLD_WIDTH - 40,
        height: WORLD_HEIGHT - 40,
        fill: 'none',
        stroke: '#c9a056',
        'stroke-width': '2',
        'stroke-opacity': '0.78'
      },
      parent
    );

    // 右上角古风卷轴标题牌（自动停靠在 11200 × 7200 全景画幅右上角）
    const titleG = el('g', { transform: `translate(${WORLD_WIDTH - 760}, 44)` }, parent);
    el('rect', { x: 0, y: 0, width: 708, height: 78, rx: 12, fill: '#f7eed6', 'fill-opacity': '0.92', stroke: '#704f22', 'stroke-width': '3.5' }, titleG);
    el('rect', { x: 7, y: 7, width: 694, height: 64, rx: 7, fill: 'none', stroke: '#c29747', 'stroke-width': '1.6' }, titleG);
    const titleText = el('text', { x: 354, y: 50, 'text-anchor': 'middle', 'font-size': '28', 'font-weight': '800', fill: '#2c1e0e', 'letter-spacing': '2.5', class: 'scroll-title-font' }, titleG);
    titleText.textContent = '《凡人修仙传》人界全景舆图（含五大界域）';

    // 全景大洋区域的精致水波纹饰
    const waveG = el('g', { stroke: '#effafa', 'stroke-opacity': '0.24', 'stroke-width': '2.6', fill: 'none' }, parent);
    const waveSpots = [
      [560, 290], [3480, 320], [5680, 360], [8260, 380], [10480, 420],
      [3720, 1780], [5160, 2240], [3620, 3420], [2680, 4120], [2620, 6280],
      [8180, 2680], [8240, 3880], [8220, 5680], [10620, 3480], [5420, 6960], [7280, 6940]
    ];
    for (const [wx, wy] of waveSpots) {
      el('path', { d: `M ${wx-96},${wy} Q ${wx-48},${wy-18} ${wx},${wy} T ${wx+96},${wy}` }, waveG);
      el('path', { d: `M ${wx-68},${wy+20} Q ${wx-34},${wy+7} ${wx},${wy+20} T ${wx+68},${wy+20}` }, waveG);
    }

    // 柔雅弧形「远隔重洋」海图示意分隔线（西隔乱星海、东隔天沙大陆与五龙海）
    el(
      'path',
      {
        d: 'M 3660,1260 Q 3780,2960 3180,3560 Q 2040,3820 340,3680',
        fill: 'none',
        stroke: '#f4f0dc',
        'stroke-opacity': '0.42',
        'stroke-width': '4.8',
        'stroke-dasharray': '24 20'
      },
      parent
    );
    el(
      'path',
      {
        d: 'M 8180,680 Q 8320,3580 8180,6420',
        fill: 'none',
        stroke: '#f4f0dc',
        'stroke-opacity': '0.42',
        'stroke-width': '4.8',
        'stroke-dasharray': '24 20'
      },
      parent
    );
    const sepW = el('text', { x: 3680, y: 3180, 'text-anchor': 'middle', 'font-size': '28', 'font-weight': '700', fill: '#f7f3e3', 'fill-opacity': '0.72', 'letter-spacing': '6', transform: 'rotate(-24 3680 3180)', class: 'scroll-title-font' }, parent);
    sepW.textContent = '～ 遠隔重洋 · 亂星海孤懸千萬里 ～';
    const sepE = el('text', { x: 8290, y: 3560, 'text-anchor': 'middle', 'font-size': '28', 'font-weight': '700', fill: '#f7f3e3', 'fill-opacity': '0.72', 'letter-spacing': '6', transform: 'rotate(90 8290 3560)', class: 'scroll-title-font' }, parent);
    sepE.textContent = '～ 遠隔重洋 · 天沙與五龍海相隔千萬里 ～';

    // 中北开阔海面上的古卷「人界輿圖總覽」牌匾（乱星海与无边海之间宽阔大洋）
    const ovG = el('g', { transform: 'translate(3840, 290)', opacity: '0.92' }, parent);
    el('rect', { x: 0, y: 0, width: 1120, height: 720, rx: 20, fill: '#f7eed6', 'fill-opacity': '0.88', stroke: '#5d431d', 'stroke-width': '5' }, ovG);
    el('rect', { x: 18, y: 18, width: 1084, height: 684, rx: 12, fill: 'none', stroke: '#c69e52', 'stroke-width': '2.4', 'stroke-dasharray': '10 6' }, ovG);
    const ovTitle = el('text', { x: 560, y: 92, 'text-anchor': 'middle', 'font-size': '52', 'font-weight': '800', fill: '#33220f', 'letter-spacing': '12', class: 'scroll-title-font' }, ovG);
    ovTitle.textContent = '人 界 輿 圖 總 覽';
    el('line', { x1: 108, y1: 124, x2: 1012, y2: 124, stroke: '#a87d38', 'stroke-width': '2.6' }, ovG);
    const ovLines = [
      '• 西北乱星海：一城三十六星岛 + 外星海妖海，虚天殿每三百年随机降临',
      '• 西南阴冥之地：黑雾连通之绝灵异空间（石村 · 阴兽 · 暴风山裂缝）',
      '• 极北无边海：神仙难飞浑浊无际，海底封镇魔气大漩涡（太真门/真极门）',
      '• 天南与草原：四大联盟 · 越国故地 · 万里黄土野地 · 慕兰/天澜同一大草原',
      '• 中央大晋皇朝：36大郡108州（逾天南十倍）· 七城晋京 · 昆吾/阴阳窟/火狱',
      '• 东北天沙大陆：人界著名庚精产矿大界 · 化神淬体险峰 · 灰气童子告别处',
      '• 东南五龙海：大晋化神秘阵直达 · 碧仙子石亭灵岛 · 雾海空间节点飞升灵界',
      '• 比例尺说明：画幅已大幅拓宽留洋，虚线跨海通路实隔不知多少千万里'
    ];
    ovLines.forEach((line, idx) => {
      const lt = el('text', { x: 56, y: 184 + idx * 62, 'font-size': '27', 'font-weight': '700', fill: '#4a361d', class: 'scroll-title-font' }, ovG);
      lt.textContent = line;
    });

    // 精致古风罗盘（悬浮在总览牌匾下方开阔海面）
    const comp = el('g', { transform: 'translate(4400, 1340) scale(2.4)', opacity: '0.88' }, parent);
    el('circle', { cx: 0, cy: 0, r: 58, fill: '#f7eed6', 'fill-opacity': '0.78', stroke: '#6c4d21', 'stroke-width': '2.5' }, comp);
    el('circle', { cx: 0, cy: 0, r: 48, fill: 'none', stroke: '#a87d38', 'stroke-width': '1.2', 'stroke-dasharray': '4 3' }, comp);
    // 8向星芒
    el('path', { d: 'M 0,-50 L 9,-9 L 50,0 L 9,9 L 0,50 L -9,9 L -50,0 L -9,-9 Z', fill: '#9f6e24', stroke: '#3c2810', 'stroke-width': '1.2' }, comp);
    el('path', { d: 'M -32,-32 L 0,-7 L 32,-32 L 7,0 L 32,32 L 0,7 L -32,32 L -7,0 Z', fill: '#d6b062', stroke: '#5a3e17', 'stroke-width': '1' }, comp);
    el('circle', { cx: 0, cy: 0, r: 6, fill: '#f7eed6', stroke: '#3c2810', 'stroke-width': '1.5' }, comp);
    const dirs = [
      { t: '北', x: 0, y: -64 },
      { t: '南', x: 0, y: 78 },
      { t: '东', x: 70, y: 6 },
      { t: '西', x: -70, y: 6 }
    ];
    for (const d of dirs) {
      const t = el(
        'text',
        {
          x: d.x,
          y: d.y,
          'text-anchor': 'middle',
          'font-size': '18',
          'font-weight': '800',
          fill: '#2c1e0e',
          class: 'scroll-title-font',
          'paint-order': 'stroke',
          stroke: '#f7eed6',
          'stroke-width': '4'
        },
        comp
      );
      t.textContent = d.t;
    }
  }

  renderCrossSeaLinks(parent) {
    parent.innerHTML = '';
    for (const link of CROSS_SEA_LINKS) {
      const a = this.poiById.get(link.from);
      const b = this.poiById.get(link.to);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2 + (link.bendX || 0);
      const my = (a.y + b.y) / 2 + (link.bendY || 0);
      const d = `M ${a.x},${a.y} Q ${mx},${my} ${b.x},${b.y}`;
      el('path', {
        d,
        fill: 'none',
        stroke: '#fffaf0',
        'stroke-opacity': '0.26',
        'stroke-width': '5.5',
        'stroke-dasharray': link.dash
      }, parent);
      el('path', {
        d,
        fill: 'none',
        stroke: link.color,
        'stroke-opacity': '0.62',
        'stroke-width': '2.8',
        'stroke-dasharray': link.dash
      }, parent);
      el('circle', { cx: a.x, cy: a.y, r: 9, fill: link.color, 'fill-opacity': '0.82', stroke: '#fffaf0', 'stroke-width': '2.5' }, parent);
      el('circle', { cx: b.x, cy: b.y, r: 9, fill: link.color, 'fill-opacity': '0.82', stroke: '#fffaf0', 'stroke-width': '2.5' }, parent);
    }
  }

  renderJourneyRoutes(activeStageId = null) {
    this.layers.journey.innerHTML = '';
    for (const stage of JOURNEY_STAGES) {
      const pts = stage.stops.map((id) => this.poiById.get(id)).filter(Boolean);
      if (pts.length < 2) continue;
      const isActive = !activeStageId || activeStageId === stage.id;
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ');

      el(
        'path',
        {
          d,
          fill: 'none',
          stroke: '#fffaf0',
          'stroke-width': isActive ? '8' : '4',
          'stroke-opacity': isActive ? '0.82' : '0.25',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        },
        this.layers.journey
      );
      el(
        'path',
        {
          d,
          fill: 'none',
          stroke: stage.color,
          'stroke-width': isActive ? '4.2' : '2',
          'stroke-opacity': isActive ? '0.96' : '0.32',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          class: isActive ? 'animated-dash' : ''
        },
        this.layers.journey
      );
    }
  }

  renderMeasureLine(poiA, poiB) {
    this.layers.measure.innerHTML = '';
    if (!poiA) return;
    el('circle', { cx: poiA.x, cy: poiA.y, r: 10, fill: '#b8862d', 'fill-opacity': '0.38', stroke: '#fffaf0', 'stroke-width': '2.5' }, this.layers.measure);
    if (!poiB) return;

    el('line', { x1: poiA.x, y1: poiA.y, x2: poiB.x, y2: poiB.y, stroke: '#fffaf0', 'stroke-width': '6', 'stroke-opacity': '0.85' }, this.layers.measure);
    el('line', { x1: poiA.x, y1: poiA.y, x2: poiB.x, y2: poiB.y, stroke: '#c82333', 'stroke-width': '3.4', class: 'animated-dash' }, this.layers.measure);
    el('circle', { cx: poiB.x, cy: poiB.y, r: 10, fill: '#c82333', 'fill-opacity': '0.38', stroke: '#fffaf0', 'stroke-width': '2.5' }, this.layers.measure);
  }

  renderMarkers() {
    this.markersLayer.innerHTML = '';
    this.markerNodes.clear();

    for (const poi of POIS) {
      const fac = FACTIONS[poi.faction] || FACTIONS.all;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `poi-node style-${poi.style} tier-${poi.tier}`;
      node.dataset.id = poi.id;
      node.style.left = `${(poi.x / WORLD_WIDTH) * 100}%`;
      node.style.top = `${(poi.y / WORLD_HEIGHT) * 100}%`;
      node.style.setProperty('--fac-color', poi.badgeBg || fac.color);
      node.style.setProperty('--badge-bg', poi.badgeBg || fac.badgeBg);
      node.style.setProperty('--badge-text', fac.badgeText);

      if (poi.style === 'country') {
        node.innerHTML = `
          <span class="country-dot"></span>
          <span class="country-name">${poi.name}</span>
        `;
      } else if (poi.style === 'portal') {
        node.innerHTML = `
          <span class="portal-badge">${poi.name}</span>
        `;
      } else {
        node.innerHTML = `
          <span class="plaque-badge">
            <span class="plaque-dot"></span>
            <span class="plaque-text">${poi.name}</span>
          </span>
        `;
      }

      node.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelectPoi(poi);
      });

      this.markersLayer.appendChild(node);
      this.markerNodes.set(poi.id, node);
    }

    this.updateMarkerPresentation();
  }

  setOfficialOpacity(val) {
    this.officialOpacity = Math.max(0, Math.min(1, val));
    if (this.layers.officialOverlay) {
      this.layers.officialOverlay.style.opacity = String(this.officialOpacity);
    }
    // 叠加官方原图时自动淡出我们的矢量大字，避免与原图自带文字重影
    if (this.layers.macroLabels) {
      this.layers.macroLabels.style.opacity = String(Math.max(0.05, 1 - this.officialOpacity * 1.1));
    }
  }

  setLayerVisibility(layerName, visible) {
    if (layerName === 'markers') {
      this.showMarkers = visible;
      this.markersLayer.style.display = visible ? '' : 'none';
      return;
    }
    if (layerName === 'allLabels') {
      this.showAllLabels = visible;
      this.updateMarkerPresentation();
      return;
    }
    const node = this.layers[layerName];
    if (node) {
      node.style.display = visible ? '' : 'none';
    }
  }

  setZoom(zoom) {
    this.currentZoom = zoom;
    if (this.layers.macroLabels && this.officialOpacity < 0.5) {
      // 放大到宗门详图时，宏观大字柔和淡化让位给精细地标
      this.layers.macroLabels.style.opacity = zoom >= 1.5 ? '0.32' : zoom >= 1.05 ? '0.58' : '0.88';
    }
    this.updateMarkerPresentation();
  }

  setFactionFilter(factionId) {
    this.activeFaction = factionId;
    this.updateMarkerPresentation();
  }

  setSelectedPoi(poiId) {
    this.selectedPoiId = poiId;
    this.updateMarkerPresentation();
  }

  setHighlightedPois(poiIdSet) {
    this.highlightedPoiIds = poiIdSet;
    this.updateMarkerPresentation();
  }

  updateMarkerPresentation() {
    // 屏幕空间清晰缩放：适配 11200 × 7200 全景大洋
    const invScale = Math.max(0.45, Math.min(3.55, 1 / Math.pow(this.currentZoom, 0.78)));
    const markerScale = Math.max(0.42, Math.min(1.16, this.currentZoom * invScale));

    for (const poi of POIS) {
      const node = this.markerNodes.get(poi.id);
      if (!node) continue;

      const isSelected = poi.id === this.selectedPoiId;
      const matchesFaction = this.activeFaction === 'all' || poi.faction === this.activeFaction;
      const isHighlighted = !this.highlightedPoiIds || this.highlightedPoiIds.has(poi.id);

      // 分级 LOD：全境纵览（< 0.42）展核心 tier 1；中距（0.42~0.82）展 tier 2；深缩放（>= 0.82）全显 tier 3
      let visibleByLod = true;
      if (!this.showAllLabels && !isSelected && this.activeFaction === 'all' && !this.highlightedPoiIds) {
        if (poi.tier === 3 && this.currentZoom < 0.82) visibleByLod = false;
        if (poi.tier === 2 && this.currentZoom < 0.42) visibleByLod = false;
      }

      node.style.display = matchesFaction && visibleByLod ? 'inline-flex' : 'none';
      node.classList.toggle('selected', isSelected);
      node.classList.toggle('dimmed', Boolean(this.highlightedPoiIds && !isHighlighted));
      node.style.transform = `translate(-50%, -50%) scale(${markerScale.toFixed(3)})`;
    }
  }
}
