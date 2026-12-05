const fieldLabels = {
  epd: ['Entrance pupil · µm', '入瞳直径 · µm'],
  targetEfl: ['Target EFL · mm', '目标焦距 · mm'],
  fields: ['Half-field angles · °', '半视场角 · °'],
  wavelengths: ['Wavelengths · µm', '波长 · µm'],
  primary: ['Primary wavelength · µm', '主波长 · µm'],
  radius: ['Radius · µm', '曲率半径 · µm'],
  thickness: ['Thickness · µm', '厚度 · µm'],
  semiDiameter: ['Clear semi-diameter · µm', '通光半径 · µm'],
  conic: ['Conic', '圆锥系数'],
  glass: ['Glass', '玻璃'],
  coefficients: ['Asphere coefficients', '非球面系数'],
  stop: ['Stop', '光阑'],
  reference: ['Glass catalogue', '玻璃目录']
};

export function setupPrescriptionReview({ getDesign, getRevision, getLanguage, validate, verify, apply, activity }) {
  const at = id => document.getElementById(id);
  const L = (en, zh) => getLanguage() === 'zh' ? zh : en;
  const panel = at('prescription-review');
  const status = at('review-status');
  const applyButton = at('review-apply');
  const discardButton = at('review-discard');
  let proposal = null;
  let verifying = false;
  let issue = '';
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const display = value => Array.isArray(value) ? value.map(display).join(', ')
    : typeof value === 'number' ? String(Number(value.toPrecision(9)))
      : typeof value === 'boolean' ? value ? L('Yes','是') : L('No','否') : value ?? '—';
  function difference(base, candidate) {
    const changed = [];
    for (const key of ['epd','targetEfl','fields','wavelengths','primary']) {
      if (!same(base[key],candidate[key])) changed.push({key, previous:base[key], next:candidate[key]});
    }
    if (base.surfaces.length !== candidate.surfaces.length) return changed;
    for (let i=0; i<candidate.surfaces.length; i++) {
      const before = base.surfaces[i], after = candidate.surfaces[i];
      for (const key of ['radius','thickness','semiDiameter','conic','glass','reference','stop','coefficients']) {
        if (!same(before[key] ?? null, after[key] ?? null)) changed.push({key, surface:i+1, previous:before[key], next:after[key]});
      }
    }
    return changed;
  }
  function render() {
    panel.hidden = !proposal;
    if (!proposal) return;
    const table = at('review-rows');
    table.replaceChildren();
    for (const row of proposal.changes) {
      const line = document.createElement('tr');
      const label = (row.surface ? 'S'+row.surface+' · ' : '') + L(...fieldLabels[row.key]);
      const valueForDisplay = value => row.key === 'targetEfl' ? display(value/1000) : display(value);
      for (const value of [label,valueForDisplay(row.previous),valueForDisplay(row.next)]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        line.append(cell);
      }
      table.append(line);
    }
    const stale = getRevision() !== proposal.revision;
    status.textContent = stale ? L('The design changed. Discard this proposal and ask again.','处方已改变，请丢弃此提案后重新询问。')
      : verifying ? L('Running ray tracing and physical checks…','正在追迹并检查物理约束…')
      : issue || L('Validate with the optical engine before applying.','应用前会先通过光学引擎验证。');
    applyButton.disabled = verifying || stale;
    discardButton.disabled = verifying;
  }
  function stage(edit, {replace=false}={}) {
    if (verifying) throw Error('A proposal is being verified.');
    const revision = getRevision();
    if (proposal && proposal.revision !== revision) throw Error('Workspace changed. Discard the stale proposal before proposing more changes.');
    const base = proposal?.base || getDesign();
    const next = structuredClone(replace ? base : proposal?.candidate || base);
    edit(next);
    validate(next);
    const changes = difference(base,next);
    proposal = changes.length ? {base, candidate:next, revision, changes} : null;
    issue = '';
    render();
    return {status:changes.length ? 'pending_review' : 'no_change', applied:false, changes};
  }
  discardButton.addEventListener('click', () => { proposal=null; issue=''; render(); });
  applyButton.addEventListener('click', async () => {
    if (!proposal || verifying || proposal.revision !== getRevision()) return;
    const snapshot = proposal;
    verifying = true;
    issue = '';
    render();
    try {
      const measured = await verify(snapshot.candidate);
      if (snapshot.revision !== getRevision()) throw Error(L('Design changed during verification.','验证过程中处方已改变。'));
      if (!measured?.physicalValidation?.passed) throw Error(L('Physical verification did not pass.','物理验证未通过。'));
      const count = snapshot.changes.length;
      apply(snapshot.candidate, measured);
      proposal = null;
      activity('Applied reviewed AI proposal · '+count+' parameters');
    } catch (error) {
      issue = error.message;
    } finally {
      verifying = false;
      render();
    }
  });
  document.addEventListener('lensdesigner-language-changed', render);
  document.addEventListener('lensdesigner-design-changed', render);
  return { stage };
}
