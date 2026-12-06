import {getLanguage, initLanguage} from './i18n-20261130c2.js';

const label = (en, zh) => getLanguage() === 'zh' ? zh : en;

document.addEventListener('lensdesigner-language-changed', () => {
  document.title = label('Team papers · LensDesigner', '团队论文 · LensDesigner');
  for (const status of document.querySelectorAll('.paper-copy-status')) status.textContent = '';
});

for (const group of document.querySelectorAll('.paper-citation-block')) {
  const citation = group.querySelector('.citation-bibtex');
  const details = group.querySelector('.paper-citation');
  const status = group.querySelector('.paper-copy-status');
  const download = group.querySelector('[data-download-citation]');
  const bibtex = citation.textContent.trim();
  group.querySelector('[data-copy-citation]').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(bibtex);
      status.textContent = label('BibTeX copied.', '已复制 BibTeX。');
    } catch {
      details.open = true;
      citation.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(citation);
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = label('Citation selected. Use your device’s copy command.', '引用已选中，可使用系统复制命令。');
    }
  });
  download.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([bibtex + '\n'], {type:'text/plain;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = download.dataset.downloadCitation;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

initLanguage();
