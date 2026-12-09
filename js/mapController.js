import { WORLD_WIDTH, WORLD_HEIGHT, LI_PER_UNIT } from '../data/mapData.js?v=globe1';

export class MapController {
  constructor(viewportEl, stageEl, onViewChange) {
    this.viewport = viewportEl;
    this.stage = stageEl;
    this.onViewChange = onViewChange;

    this.minZoom = 0.055;
    this.maxZoom = 4.8;

    this.x = 0;
    this.y = 0;
    this.zoom = 0.095;

    this.isDragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.pointers = new Map();
    this.lastPinchDist = null;
    this.animFrame = null;

    this.bindEvents();
  }

  bindEvents() {
    this.viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.stopAnimation();
        const rect = this.viewport.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        this.zoomAt(this.zoom * factor, cx, cy);
      },
      { passive: false }
    );

    this.viewport.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.poi-node')) return;
      this.stopAnimation();
      this.viewport.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 1) {
        this.isDragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.viewport.classList.add('dragging');
      } else if (this.pointers.size === 2) {
        this.isDragging = false;
        this.lastPinchDist = this.getPinchDistance();
      }
    });

    this.viewport.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2) {
        const dist = this.getPinchDistance();
        if (this.lastPinchDist && dist > 10) {
          const rect = this.viewport.getBoundingClientRect();
          const mid = this.getPinchMidpoint();
          this.zoomAt(this.zoom * (dist / this.lastPinchDist), mid.x - rect.left, mid.y - rect.top);
        }
        this.lastPinchDist = dist;
      } else if (this.isDragging && this.pointers.size === 1) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.x += dx;
        this.y += dy;
        this.clamp();
        this.applyTransform();
      }
    });

    const endPointer = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.lastPinchDist = null;
      if (this.pointers.size === 0) {
        this.isDragging = false;
        this.viewport.classList.remove('dragging');
      }
    };

    this.viewport.addEventListener('pointerup', endPointer);
    this.viewport.addEventListener('pointercancel', endPointer);

    this.viewport.addEventListener('dblclick', (e) => {
      if (e.target.closest('.poi-node')) return;
      const rect = this.viewport.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - this.x) / this.zoom;
      const worldY = (e.clientY - rect.top - this.y) / this.zoom;
      this.flyTo(worldX, worldY, Math.min(this.maxZoom, this.zoom * 1.55), 360);
    });

    window.addEventListener('resize', () => {
      this.clamp();
      this.applyTransform();
    });
  }

  getPinchDistance() {
    const pts = [...this.pointers.values()];
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  getPinchMidpoint() {
    const pts = [...this.pointers.values()];
    return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  }

  clamp() {
    const vw = this.viewport.clientWidth;
    const vh = this.viewport.clientHeight;
    const mapW = WORLD_WIDTH * this.zoom;
    const mapH = WORLD_HEIGHT * this.zoom;
    const margin = 140;
    const padTop = vw > 768 ? 92 : 96;
    const padBottom = 64;
    const padRight = vw > 768 ? 64 : 8;
    const padLeft = 8;

    if (mapW <= vw - padLeft - padRight) {
      this.x = padLeft + (vw - padLeft - padRight - mapW) / 2;
    } else if (mapW <= vw) {
      this.x = (vw - mapW) / 2;
    } else {
      this.x = Math.min(margin, Math.max(vw - mapW - margin, this.x));
    }

    if (mapH <= vh - padTop - padBottom) {
      this.y = padTop + (vh - padTop - padBottom - mapH) / 2;
    } else if (mapH <= vh) {
      this.y = (vh - mapH) / 2;
    } else {
      this.y = Math.min(margin, Math.max(vh - mapH - margin, this.y));
    }
  }

  zoomAt(targetZoom, screenX, screenY) {
    const nextZoom = Math.max(this.minZoom, Math.min(this.maxZoom, targetZoom));
    const worldX = (screenX - this.x) / this.zoom;
    const worldY = (screenY - this.y) / this.zoom;
    this.zoom = nextZoom;
    this.x = screenX - worldX * this.zoom;
    this.y = screenY - worldY * this.zoom;
    this.clamp();
    this.applyTransform();
  }

  zoomByStep(factor) {
    const cx = this.viewport.clientWidth / 2;
    const cy = this.viewport.clientHeight / 2;
    const worldX = (cx - this.x) / this.zoom;
    const worldY = (cy - this.y) / this.zoom;
    this.flyTo(worldX, worldY, Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor)), 280);
  }

  flyTo(worldX, worldY, targetZoom = 1.5, duration = 520) {
    this.stopAnimation();
    const vw = this.viewport.clientWidth;
    const vh = this.viewport.clientHeight;

    const endZoom = Math.max(this.minZoom, Math.min(this.maxZoom, targetZoom));
    const endX = vw / 2 - worldX * endZoom;
    const endY = vh / 2 - worldY * endZoom;

    const startX = this.x;
    const startY = this.y;
    const startZoom = this.zoom;
    const startTime = performance.now();

    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.zoom = startZoom + (endZoom - startZoom) * ease;
      this.x = startX + (endX - startX) * ease;
      this.y = startY + (endY - startY) * ease;
      this.clamp();
      this.applyTransform();

      if (t < 1) {
        this.animFrame = requestAnimationFrame(step);
      } else {
        this.animFrame = null;
      }
    };

    this.animFrame = requestAnimationFrame(step);
  }

  fitWorld() {
    const vw = this.viewport.clientWidth;
    const vh = this.viewport.clientHeight;
    const padTop = vw > 768 ? 96 : 108;
    const padBottom = 68;
    const padRight = vw > 768 ? 72 : 16;
    const padLeft = 16;
    const availW = Math.max(200, vw - padLeft - padRight);
    const availH = Math.max(200, vh - padTop - padBottom);
    const fitZoom = Math.max(this.minZoom, Math.min(availW / WORLD_WIDTH, availH / WORLD_HEIGHT));
    const offsetCenterX = (padLeft - padRight) / 2 / fitZoom;
    const offsetCenterY = (padBottom - padTop) / 2 / fitZoom;
    this.flyTo(WORLD_WIDTH / 2 - offsetCenterX, WORLD_HEIGHT / 2 + offsetCenterY, fitZoom, 460);
  }

  stopAnimation() {
    if (this.animFrame) {
      cancelAnimationFrame(this.animFrame);
      this.animFrame = null;
    }
  }

  applyTransform() {
    this.stage.style.width = `${(WORLD_WIDTH * this.zoom).toFixed(2)}px`;
    this.stage.style.height = `${(WORLD_HEIGHT * this.zoom).toFixed(2)}px`;
    this.stage.style.left = `${this.x.toFixed(1)}px`;
    this.stage.style.top = `${this.y.toFixed(1)}px`;
    this.stage.style.transform = '';
    if (this.onViewChange) {
      this.onViewChange({ x: this.x, y: this.y, zoom: this.zoom });
    }
  }

  getScaleInfo() {
    const li = (80 / this.zoom) * LI_PER_UNIT;
    const text = li >= 10000 ? `约 ${(li / 10000).toFixed(1)} 万里` : `约 ${Math.round(li / 100) * 100} 里`;
    let levelText = '2D 工笔 · 全境';
    if (this.zoom >= 0.82) levelText = '全州郡 · 详图';
    else if (this.zoom >= 0.42) levelText = '州郡宗门 · 中览';
    return { text, levelText };
  }
}
