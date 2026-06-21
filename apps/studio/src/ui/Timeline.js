import { ProjectState } from '../state/ProjectState.js';
import { SelectionState } from '../state/SelectionState.js';
import { AnimationState } from '../state/AnimationState.js';
import { AnimHelper } from '../core/Animation.js';
import { EventBus } from '../utils/EventBus.js';

export class Timeline {
  constructor() {
    this._ruler    = document.getElementById('timeline-ruler');
    this._tracks   = document.getElementById('timeline-tracks');
    this._labels   = document.getElementById('timeline-labels');
    this._scrubber = document.getElementById('timeline-scrubber');
    this._playBtn  = document.getElementById('btn-play');
    this._loopBtn  = document.getElementById('btn-loop');
    this._addKfBtn = document.getElementById('btn-add-kf');
    this._timeLbl  = document.getElementById('time-display');
    this._durInput = document.getElementById('anim-duration');

    this._scrubbing = false;

    this._playBtn.addEventListener('click', () => {
      AnimationState.toggle();
      this._playBtn.textContent = AnimationState.isPlaying ? '⏸' : '▶';
    });

    this._loopBtn.addEventListener('click', () => {
      AnimationState.loop = !AnimationState.loop;
      this._loopBtn.classList.toggle('active', AnimationState.loop);
    });
    this._loopBtn.classList.toggle('active', AnimationState.loop);

    this._addKfBtn.addEventListener('click', () => {
      EventBus.emit('animate:addKeyframe');
    });

    this._durInput.addEventListener('change', () => {
      const anim = AnimationState.activeAnimation;
      if (anim) anim.duration = parseFloat(this._durInput.value) || 2;
      this.render();
    });

    // Ruler scrub
    this._ruler.addEventListener('mousedown', e => {
      this._scrubbing = true;
      this._scrubTo(e);
    });
    window.addEventListener('mousemove', e => {
      if (this._scrubbing) this._scrubTo(e);
    });
    window.addEventListener('mouseup', () => { this._scrubbing = false; });

    EventBus.on('time:changed', (t) => {
      this._updateScrubber(t);
      this._timeLbl.textContent = t.toFixed(2) + 's';
    });

    EventBus.on('timeline:refresh', () => this.render());
    EventBus.on('animation:selected', () => {
      this._durInput.value = AnimationState.duration;
      this.render();
    });
    EventBus.on('animations:changed', () => this.render());
  }

  render() {
    const anim = AnimationState.activeAnimation;
    this._tracks.innerHTML = '';
    this._labels.innerHTML = '';
    // Label header (matches ruler height)
    const rh = document.createElement('div');
    rh.style.height = '24px';
    rh.style.borderBottom = '1px solid #333';
    this._labels.appendChild(rh);

    if (!anim) return;

    this._drawRuler(anim.duration);

    for (const track of anim.tracks) {
      const bone = ProjectState.hierarchy.getBone(track.boneId);
      const boneName = bone?.name ?? track.boneId;

      const lbl = document.createElement('div');
      lbl.className = 'track-label-row';
      lbl.textContent = `${boneName} / ${track.property}`;
      this._labels.appendChild(lbl);

      const row = document.createElement('div');
      row.className = 'track-kf-row';

      for (const kf of track.keyframes) {
        const pct = (kf.time / anim.duration) * 100;
        const diamond = document.createElement('div');
        diamond.className = 'kf-diamond';
        diamond.style.left = pct + '%';
        diamond.title = `t=${kf.time.toFixed(3)} v=${kf.value.toFixed(3)}`;
        diamond.addEventListener('click', e => {
          e.stopPropagation();
          AnimationState.setTime(kf.time);
        });
        row.appendChild(diamond);
      }
      this._tracks.appendChild(row);
    }

    this._updateScrubber(AnimationState.currentTime);
  }

  _drawRuler(duration) {
    this._ruler.innerHTML = '';
    const w = this._ruler.clientWidth;
    const steps = Math.floor(duration * 10); // every 0.1s
    for (let i = 0; i <= steps; i++) {
      const t = i / 10;
      const x = (t / duration) * w;
      const tick = document.createElement('div');
      tick.style.cssText = `position:absolute;left:${x}px;top:${i % 10 === 0 ? 4 : 12}px;width:1px;height:${i%10===0?10:6}px;background:#555`;
      this._ruler.appendChild(tick);
      if (i % 10 === 0) {
        const lbl = document.createElement('div');
        lbl.style.cssText = `position:absolute;left:${x + 2}px;top:2px;font-size:9px;color:#666`;
        lbl.textContent = t.toFixed(1) + 's';
        this._ruler.appendChild(lbl);
      }
    }
  }

  _updateScrubber(t) {
    const anim = AnimationState.activeAnimation;
    const dur = anim?.duration ?? 2;
    const w = this._ruler.clientWidth;
    this._scrubber.style.left = ((t / dur) * w) + 'px';
  }

  _scrubTo(e) {
    const rect = this._ruler.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const dur = AnimationState.duration;
    AnimationState.setTime((x / rect.width) * dur);
  }
}
