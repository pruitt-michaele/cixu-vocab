(() => {
  'use strict';
  const loaded = new Map();
  const pages = new Map(MUSIC_DATA.pages.map(page => [page.pdfPage, page]));
  const byChapter = new Map(MUSIC_DATA.chapters.map(chapter => [chapter.id, chapter]));

  function loadMaterial(name) {
    if (!loaded.has(name)) {
      loaded.set(name, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = './materials/' + name + '.js';
        script.onload = () => resolve();
        script.onerror = () => {
          loaded.delete(name);
          script.remove();
          reject(new Error('资料暂时无法打开，请联网后重试。'));
        };
        document.head.append(script);
      }));
    }
    return loaded.get(name);
  }

  const pageLabel = page => byChapter.get(page.chapter).title + ' · 第' + page.page + '页';

  async function render(ref, frame, mode = 'image') {
    const page = pages.get(ref.pdfPage);
    if (!page) {
      frame.textContent = '未找到对应讲义页。';
      return;
    }
    const request = Symbol();
    frame.currentMaterial = request;
    frame.className = 'source-text material-frame';
    frame.textContent = '正在打开 ' + pageLabel(page) + '…';
    try {
      await loadMaterial(mode === 'text' ? page.chapter : MUSIC_IMAGE_INDEX[page.imageKey]);
      if (frame.currentMaterial !== request) return;
      if (mode === 'text') {
        const pre = document.createElement('pre');
        pre.textContent = window.MUSIC_TRANSCRIPTS?.[page.imageKey] || '本页为图片，文本识别未提取到内容。';
        frame.replaceChildren(pre);
      } else {
        const a = document.createElement('a');
        a.target = '_blank';
        a.rel = 'noopener';
        a.title = '查看大图';
        const image = document.createElement('img');
        image.alt = pageLabel(page);
        const imageData = window.MUSIC_IMAGES?.[page.imageKey];
        if (!imageData) throw new Error('图像不可用。');
        const [metadata, encoded] = imageData.split(',', 2);
        const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], {type: metadata.split(';')[0].slice(5)}));
        if (frame.imageUrl) URL.revokeObjectURL(frame.imageUrl);
        frame.imageUrl = url;
        a.href = url;
        image.src = url;
        a.append(image);
        frame.replaceChildren(a);
      }
    } catch (error) {
      if (frame.currentMaterial === request) frame.textContent = error.message;
    }
  }

  async function transcript() {
    await Promise.all(MUSIC_DATA.chapters.map(chapter => loadMaterial(chapter.id)));
    return MUSIC_DATA.pages.map(page => '【' + pageLabel(page) + '】\n' + MUSIC_TRANSCRIPTS[page.imageKey]).join('\n\n');
  }

  window.MusicMaterials = {render, transcript, pages, pageLabel};
})();
