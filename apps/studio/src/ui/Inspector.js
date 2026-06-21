import { ProjectState } from '../state/ProjectState.js';
import { SelectionState } from '../state/SelectionState.js';
import { EventBus } from '../utils/EventBus.js';
import { createBone } from '../data/schema.js';

export class Inspector {
  constructor() {
    this._el = document.getElementById('inspector-content');
    EventBus.on('selection:changed', () => this.render());
    EventBus.on('inspector:refresh', () => this.render());
  }

  render() {
    this._el.innerHTML = '';
    const boneId = SelectionState.boneId;
    if (boneId) { this._renderBone(boneId); return; }
    const regionId = SelectionState.regionId;
    if (regionId) { this._renderRegion(regionId); return; }
    this._el.innerHTML = '<div style="padding:8px;color:#666;font-size:11px">Nothing selected</div>';
  }

  _renderBone(boneId) {
    const node = ProjectState.hierarchy.getBone(boneId);
    if (!node) return;
    const lt = node.localTransform;
    this._row('Name',   'text',   node.name,                          val => { node.name = val; const b = ProjectState.project.bones.find(b => b.id === boneId); if (b) b.name = val; EventBus.emit('bones:changed'); });
    this._row('X',      'number', lt.x.toFixed(2),                    val => { ProjectState.updateBoneTransform(boneId, { x: parseFloat(val) }); });
    this._row('Y',      'number', lt.y.toFixed(2),                    val => { ProjectState.updateBoneTransform(boneId, { y: parseFloat(val) }); });
    this._row('Rot°',   'number', (lt.rotation * 180 / Math.PI).toFixed(1), val => { ProjectState.updateBoneTransform(boneId, { rotation: parseFloat(val) * Math.PI / 180 }); });
    this._row('ScaleX', 'number', lt.scaleX.toFixed(3),               val => { ProjectState.updateBoneTransform(boneId, { scaleX: parseFloat(val) }); });
    this._row('ScaleY', 'number', lt.scaleY.toFixed(3),               val => { ProjectState.updateBoneTransform(boneId, { scaleY: parseFloat(val) }); });
    this._row('Length', 'number', node.length.toFixed(1),             val => { node.length = parseFloat(val); const b = ProjectState.project.bones.find(b => b.id === boneId); if (b) b.length = node.length; });

    // IK Target button
    const ikBtn = document.createElement('button');
    ikBtn.style.cssText = 'width:100%;margin-top:6px;padding:4px;background:#2a2a2a;border:1px solid #444;color:#ddd;cursor:pointer;border-radius:3px;font-size:11px';
    if (node.ikTargetBoneId) {
      ikBtn.textContent = 'Remove IK Target';
      ikBtn.onclick = () => {
        const boneData = ProjectState.project.bones.find(b => b.id === boneId);
        if (boneData) boneData.ikTargetBoneId = null;
        node.ikTargetBoneId = null;
        EventBus.emit('bones:changed');
        this.render();
      };
    } else {
      ikBtn.textContent = 'Add IK Target';
      ikBtn.onclick = () => {
        const tip = node.worldTip();
        const targetBone = createBone('ik_target', null);
        targetBone.localTransform.x = tip.x;
        targetBone.localTransform.y = tip.y;
        targetBone.length = 20;
        // Set ikTargetBoneId on the data BEFORE rebuild so BoneNode picks it up
        const boneData = ProjectState.project.bones.find(b => b.id === boneId);
        if (boneData) boneData.ikTargetBoneId = targetBone.id;
        ProjectState.addBone(targetBone);
        // Update the newly created node reference after rebuild
        const nodeRef = ProjectState.hierarchy.getBone(boneId);
        if (nodeRef) nodeRef.ikTargetBoneId = targetBone.id;
        this.render();
      };
    }
    this._el.appendChild(ikBtn);
  }

  _renderRegion(regionId) {
    const region = ProjectState.project.regions.find(r => r.id === regionId);
    if (!region) return;
    this._row('Name',       'text',   region.name,       val => { region.name = val; EventBus.emit('regions:changed'); });
    this._row('Draw Order', 'number', region.drawOrder,  val => { region.drawOrder = parseInt(val); });
    this._info('Vertices',  region.mesh.vertices.length);
    this._info('Triangles', region.mesh.indices.length / 3 | 0);
    this._boneSelect('Parent Bone', region.parentBoneId, boneId => {
      region.parentBoneId = boneId || null;
    });
  }

  _row(label, type, value, onChange) {
    const row = document.createElement('div');
    row.className = 'inspector-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    const input = document.createElement('input');
    input.type  = type;
    input.value = value;
    if (type === 'number') input.step = '0.1';
    input.addEventListener('change', () => onChange(input.value));
    row.appendChild(lbl);
    row.appendChild(input);
    this._el.appendChild(row);
  }

  _info(label, value) {
    const row = document.createElement('div');
    row.className = 'inspector-row';
    row.innerHTML = `<label>${label}</label><span style="color:#ddd">${value}</span>`;
    this._el.appendChild(row);
  }

  _boneSelect(label, currentBoneId, onChange) {
    const row = document.createElement('div');
    row.className = 'inspector-row';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    const select = document.createElement('select');
    select.style.cssText = 'background:#2a2a2a;border:1px solid #444;color:#ddd;padding:2px 4px;border-radius:3px;font-size:11px;max-width:120px';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '(none)';
    select.appendChild(noneOpt);
    for (const bone of ProjectState.project.bones) {
      const opt = document.createElement('option');
      opt.value = bone.id;
      opt.textContent = bone.name;
      select.appendChild(opt);
    }
    select.value = currentBoneId ?? '';
    select.addEventListener('change', () => onChange(select.value));
    row.appendChild(lbl);
    row.appendChild(select);
    this._el.appendChild(row);
  }
}
