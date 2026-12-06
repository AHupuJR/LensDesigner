const publicationContext = {
  lensdesigner: {
    title: 'LensDesigner',
    section: 'lensdesigner',
    question: ['Explain LensDesigner in plain language: how does it choose a starting lens, improve the design, and reuse what it learns?', '请用通俗的话解读 LensDesigner：它怎样选起始结构、迭代优化，并复用学到的经验？'],
    evidence: 'LensDesigner (NeurIPS 2026; https://arxiv.org/abs/2609.30450) retrieves starting prescriptions with optics-aware retrieval from LensLib100K. Its agent takes design actions using physical simulation feedback, and a curriculum guides the reuse of design heuristics. LensArena is a benchmark of 120 design tasks.'
  },
  optiagent: {
    title: 'OPTIAGENT',
    section: 'optiagent',
    question: ['Explain OPTIAGENT in plain language: what is the difference between complete lens synthesis and lens completion, and how do the physical checks help?', '请用通俗的话解读 OPTIAGENT：完整镜头生成和处方补全有什么区别？物理约束发挥什么作用？'],
    evidence: 'OPTIAGENT (https://arxiv.org/abs/2602.23761) uses OptiDesignQA, trains for full-prescription synthesis and lens completion, aligns the model using physics-driven rewards, and refines outputs with optical optimization.'
  }
};

export function setupPaperContext({ getLanguage, activateAsk }) {
  const prompt = document.getElementById('prompt');
  const chip = document.getElementById('workspace-paper-context');
  const source = chip.querySelector('a');
  const L = (en,zh) => getLanguage()==='zh' ? zh : en;
  let selected = null;

  function render() {
    chip.hidden = !selected;
    if (!selected) return;
    source.textContent = selected.title;
    source.href = 'team-paper.html?v=20261130c4#' + selected.section;
  }

  function choose(id, focus=false) {
    if (id==='compare') {
      selected = {
        title:L('LensDesigner + OPTIAGENT','LensDesigner 与 OPTIAGENT'),
        section:'method-comparison',
        question:['Compare LensDesigner and OPTIAGENT on how they start a lens design, incorporate physics, and improve the result.','请对比 LensDesigner 与 OPTIAGENT：它们怎么获得起始处方、怎样引入物理约束、又如何改善结果？'],
        evidence:publicationContext.lensdesigner.evidence + ' ' + publicationContext.optiagent.evidence
      };
    } else {
      if (!Object.hasOwn(publicationContext,id)) return;
      selected = publicationContext[id];
    }
    activateAsk();
    prompt.value = L(...selected.question);
    render();
    if (focus) prompt.focus();
  }

  chip.querySelector('button').addEventListener('click', () => {
    selected=null;
    render();
    const address=new URL(location.href);
    address.searchParams.delete('paper');
    window.history.replaceState(null,'',address);
  });
  document.addEventListener('lensdesigner-language-changed',render);
  const id = new URLSearchParams(location.search).get('paper');
  if (id) choose(id);
  return {
    compare() { choose('compare',true); },
    evidence() {
      if (!selected) return '';
      return '\n\nThe user attached this team-paper context (verified publication metadata and summary, not the full text): ' +
        selected.evidence + ' Cite the identifiers when discussing the papers. Distinguish research capabilities from the current web workspace and avoid inventing experimental results.';
    }
  };
}
