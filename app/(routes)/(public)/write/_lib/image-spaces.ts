import { Decoration, DecorationSet } from "@tiptap/pm/view";

import { getMarkdownImageRanges } from "@/app/shared/lib/markdown";

import styles from "../Write.module.css";

import type { EditorState } from "@tiptap/pm/state";

// 원문에 문자를 추가하지 않고 이미지 구문 앞뒤에 정렬용 공간 배치
export function createImageDecorations() {
  let previous: EditorState["doc"] | undefined;
  let decorations = DecorationSet.empty;
  return (state: EditorState) => {
    if (previous === state.doc) return decorations;
    const source = state.doc.textContent;
    const widgets = getMarkdownImageRanges(source).flatMap(({ start, end }, index) => {
      if (start < 0 || end <= start) return [];
      const whitespace = source.slice(end).match(/^\s*/)?.[0] ?? "";
      const breaks = whitespace.split(/\r\n?|\n/).length - 1;
      const anchor = Decoration.widget(start + 1, () => {
        const node = document.createElement("span");
        node.className = styles.imageAnchor;
        node.dataset.imageAnchor = String(index);
        node.setAttribute("aria-hidden", "true");
        return node;
      }, { key: "image-start-" + index, side: 1, ignoreSelection: true });
      const spacer = Decoration.widget(end + 1, () => {
        const space = document.createElement("span");
        space.className = styles.imageSpace;
        space.dataset.imageIndex = String(index);
        space.dataset.breaks = String(breaks);
        space.setAttribute("aria-hidden", "true");
        return space;
      }, { key: "image-" + index + "-" + breaks, side: -1, ignoreSelection: true });
      return [anchor, Decoration.inline(start + 1, end + 1, { class: styles.imageSource }), spacer];
    });
    previous = state.doc;
    decorations = DecorationSet.create(state.doc, widgets);
    return decorations;
  };
}

// 각 이미지 다음 줄을 실제 미리보기의 다음 블록과 같은 높이로 맞춤
export function observeImageSpaces(input: HTMLElement, preview: HTMLElement) {
  const pre = input.querySelector("pre");
  const spaces = Array.from(input.querySelectorAll<HTMLElement>("[data-image-index]"));
  if (!pre || !spaces.length) return;
  const anchors = input.querySelectorAll<HTMLElement>("[data-image-anchor]");
  const figures = spaces.map(space => preview.querySelector('[data-image-index="' + space.dataset.imageIndex + '"]')?.closest("figure"));
  let frame = 0;

  // 이미지 경계는 실측값으로 고정하고 줄바꿈은 다음 문단까지의 여백에서만 차감
  const align = () => {
    const origin = pre.getBoundingClientRect().top;
    const lineHeight = parseFloat(getComputedStyle(spaces[0]).lineHeight);
    let sourceShift = 0;
    let previewShift = 0;
    const sizes = spaces.map((space, index) => {
      const figure = figures[index];
      const image = figure?.querySelector("img");
      const anchor = anchors[index];
      if (!figure || !image || !anchor || !space.getClientRects().length) return null;
      const box = image.getBoundingClientRect();
      const start = anchor.getBoundingClientRect();
      const oldBefore = parseFloat(figure.style.paddingTop) || 0;
      const oldAfter = parseFloat(figure.style.paddingBottom) || 0;
      const sourceStart = start.top + sourceShift;
      const previewStart = box.top + previewShift - oldBefore;
      const top = Math.max(sourceStart, previewStart);
      const lead = top - sourceStart;
      const before = top - previewStart;
      sourceShift += lead - start.height;
      previewShift += before - oldBefore;

      const rect = space.getBoundingClientRect();
      const sourceTop = rect.top + sourceShift;
      const breaks = Number(space.dataset.breaks);
      const line = breaks ? lineHeight : 0;
      const next = figure.nextElementSibling;
      const target = next ? next.getBoundingClientRect().top : figure.getBoundingClientRect().bottom;
      const delta = target + previewShift - oldAfter - sourceTop - (next ? breaks * lineHeight : 0);
      const gap = Math.max(0, delta);
      const after = next ? Math.max(0, -delta) : 0;
      const labelStart = sourceTop + line - top;
      const dimensions = image.naturalWidth && box.height - labelStart >= 40
        ? image.naturalWidth + " × " + image.naturalHeight : "";
      sourceShift += gap + line - rect.height;
      previewShift += after - oldAfter;
      return { lead, before, after, gap, top: top - origin, box, labelStart, dimensions };
    });
    sizes.forEach((size, index) => {
      const figure = figures[index];
      if (figure) {
        figure.style.paddingTop = size?.before ? size.before + "px" : "";
        figure.style.paddingBottom = size?.after ? size.after + "px" : "";
      }
      const anchor = anchors[index];
      if (anchor) anchor.style.height = size?.lead ? size.lead + "px" : "";
      const space = spaces[index];
      space.style.setProperty("--image-space", (size?.gap ?? 0) + "px");
      space.style.setProperty("--image-top", (size?.top ?? 0) + "px");
      space.style.setProperty("--image-height", (size?.box.height ?? 0) + "px");
      space.style.setProperty("--image-width", (size?.box.width ?? 0) + "px");
      space.style.setProperty("--label-start", (size?.dimensions ? size.labelStart : 0) + "px");
      space.dataset.dimensions = size?.dimensions ?? "";
    });
  };

  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(align);
  });
  observer.observe(input);
  observer.observe(pre);
  observer.observe(preview);
  for (const figure of figures) {
    if (!figure) continue;
    observer.observe(figure);
    const image = figure.querySelector("img");
    if (image) observer.observe(image);
  }
  preview.addEventListener("load", align, true);
  align();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    preview.removeEventListener("load", align, true);
    for (const figure of figures) {
      if (!figure) continue;
      figure.style.paddingTop = "";
      figure.style.paddingBottom = "";
    }
  };
}
