// 원본 이미지 크기와 빈 파일명에 맞추어 편집기 표시만 갱신
function updateDimensions(target: Element | null, image?: HTMLImageElement | null) {
  if (!target) return;
  const width = image?.naturalWidth || image?.getAttribute("width");
  const height = image?.naturalHeight || image?.getAttribute("height");
  const pixels = width && height ? width + " × " + height : "";
  const value = pixels && target.getAttribute("data-image-size") === "named" ? " (" + pixels + ")" : pixels;
  if (target.textContent !== value) target.textContent = value;
}

// 각 이미지 다음 줄을 실제 미리보기의 다음 블록과 같은 높이로 맞춤
export function observeImageSpaces(input: HTMLElement, preview: HTMLElement) {
  const pre = input.querySelector("pre");
  const spaces = Array.from(input.querySelectorAll<HTMLElement>("[data-image-index]"));
  if (!pre || !spaces.length) return;
  const stacked = window.matchMedia("(max-width: 680px)");
  const pairs = spaces.map(space => {
    const figure = preview.querySelector<HTMLElement>('figure[data-image-index="' + space.dataset.imageIndex + '"]');
    return {
      space,
      figure,
      image: figure?.querySelector("img"),
      caption: space.querySelector("textarea"),
      dimensions: space.querySelector("[data-image-size]"),
    };
  });
  let frame = 0;

  // 이미지 경계는 실측값으로 고정하고 줄바꿈은 다음 문단까지의 여백에서만 차감
  const align = () => {
    const lineHeight = parseFloat(getComputedStyle(spaces[0]).lineHeight);
    let sourceShift = 0;
    let previewShift = 0;
    const sizes = pairs.map(({ space, figure, image, caption }) => {
      if (!figure || !image || stacked.matches || !space.getClientRects().length) return null;
      const box = image.getBoundingClientRect();
      const start = space.getBoundingClientRect();
      const captionHeight = caption ? caption.getBoundingClientRect().height + parseFloat(getComputedStyle(caption).marginTop) : 0;
      const sourceHeight = box.height + captionHeight;
      const oldBefore = parseFloat(figure.style.paddingTop) || 0;
      const oldAfter = parseFloat(figure.style.paddingBottom) || 0;
      const sourceStart = start.top + sourceShift;
      const previewStart = box.top + previewShift - oldBefore;
      const top = Math.max(sourceStart, previewStart);
      const lead = top - sourceStart;
      const before = top - previewStart;
      previewShift += before - oldBefore;

      const breaks = Number(space.dataset.breaks);
      const next = figure.nextElementSibling;
      const target = next ? next.getBoundingClientRect().top : figure.getBoundingClientRect().bottom;
      const delta = target + previewShift - oldAfter - top - sourceHeight - (next ? breaks * lineHeight : 0);
      const gap = Math.max(0, delta);
      const after = next ? Math.max(0, -delta) : 0;
      sourceShift += lead + sourceHeight + gap - start.height;
      previewShift += after - oldAfter;
      return { lead, before, after, gap, box };
    });
    sizes.forEach((size, index) => {
      const { space, figure, image, dimensions } = pairs[index];
      if (figure) {
        figure.style.paddingTop = size?.before ? size.before + "px" : "";
        figure.style.paddingBottom = size?.after ? size.after + "px" : "";
      }
      space.style.paddingTop = size?.lead ? size.lead + "px" : "";
      space.style.paddingBottom = size?.gap ? size.gap + "px" : "";
      space.style.setProperty("--image-height", size?.box.height ? size.box.height + "px" : "auto");
      space.style.setProperty("--image-width", size?.box.width ? size.box.width + "px" : "100%");
      space.dataset.compact = String(Boolean(size && size.box.height < 96));
      updateDimensions(dimensions, image);
    });
  };

  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(align);
  });
  observer.observe(input);
  observer.observe(pre);
  observer.observe(preview);
  for (const { figure, image, caption } of pairs) {
    if (figure) observer.observe(figure);
    if (image) observer.observe(image);
    if (caption) observer.observe(caption);
  }
  stacked.addEventListener("change", align);
  preview.addEventListener("load", align, true);
  align();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    stacked.removeEventListener("change", align);
    preview.removeEventListener("load", align, true);
    for (const { figure } of pairs) {
      if (!figure) continue;
      figure.style.paddingTop = "";
      figure.style.paddingBottom = "";
    }
  };
}
