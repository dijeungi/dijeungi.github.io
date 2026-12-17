import { Schema } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";

import { getMarkdownImageRanges } from "@/app/shared/lib/markdown";

import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";

export const sourceSchema = new Schema({
  nodes: {
    doc: { content: "source" },
    source: { content: "(text | image)*", marks: "", code: true, toDOM: () => ["pre", 0] },
    text: {},
    image: {
      inline: true,
      atom: true,
      selectable: true,
      attrs: { raw: {}, labelEnd: {}, index: {}, breaks: {}, caption: {} },
      leafText: node => node.attrs.raw,
      toDOM: ({ attrs }) => ["span", attrs.raw],
    },
  },
});

// 마크다운 파서가 인식한 이미지 구문만 단일 선택 단위로 변환
function sourceDocument(markdown: string) {
  const nodes: Node[] = [];
  let cursor = 0;
  getMarkdownImageRanges(markdown).forEach(({ start, labelEnd, end, caption }, index) => {
    if (start < cursor || labelEnd < start + 2 || labelEnd >= end || markdown[labelEnd] !== "]") return;
    if (start > cursor) nodes.push(sourceSchema.text(markdown.slice(cursor, start)));
    const whitespace = markdown.slice(end).match(/^\s*/)?.[0] ?? "";
    const breaks = whitespace.split(/\r\n?|\n/).length - 1;
    nodes.push(sourceSchema.nodes.image.create({
      raw: markdown.slice(start, end),
      labelEnd: labelEnd - start,
      index,
      breaks,
      caption,
    }));
    cursor = end;
  });
  if (cursor < markdown.length) nodes.push(sourceSchema.text(markdown.slice(cursor)));
  return sourceSchema.nodes.doc.create(null, sourceSchema.nodes.source.create(null, nodes));
}

// 이미지 하나를 한 칸으로 세는 편집기 위치를 마크다운 원문 위치로 변환
export function markdownOffset(doc: Node, position: number) {
  return doc.textBetween(1, Math.max(1, position), "").length;
}

// 이미지 내부를 가리키는 원문 위치는 해당 이미지의 경계로 이동
function editorPosition(doc: Node, offset: number, roundUp: boolean) {
  const source = doc.firstChild!;
  let position = 1;
  for (let i = 0; i < source.childCount; i++) {
    const child = source.child(i);
    if (offset <= 0) return position;
    const length = child.textContent.length;
    if (offset < length) return position + (child.isText ? offset : Number(roundUp));
    position += child.nodeSize;
    offset -= length;
  }
  return position;
}

// 취소와 다시 실행 시 이미지 선택과 텍스트 커서 복원
export function sourceSelection(doc: Node, start: number, end: number) {
  const from = editorPosition(doc, start, start === end);
  const to = editorPosition(doc, end, true);
  if (to === from + 1 && doc.nodeAt(from)?.type === sourceSchema.nodes.image) {
    return NodeSelection.create(doc, from);
  }
  return TextSelection.create(doc, from, to);
}

// 붙여넣은 이미지와 캡션 변경을 반영하면서 기존 커서와 선택 범위 유지
export function syncMarkdownSource(state: EditorState, markdown: string) {
  const { doc, selection } = state;
  const next = sourceDocument(markdown);
  const start = doc.content.findDiffStart(next.content);
  if (start === null) return state;
  const { a, b } = doc.content.findDiffEnd(next.content)!;
  const overlap = Math.max(0, start - Math.min(a, b));
  const tr = state.tr.replace(start, a + overlap, next.slice(start, b + overlap));
  const previous = doc.textContent;
  if (!previous) tr.setSelection(TextSelection.create(tr.doc, 1));
  else if (previous === markdown) {
    tr.setSelection(sourceSelection(tr.doc, markdownOffset(doc, selection.from), markdownOffset(doc, selection.to)));
  }
  return state.apply(tr);
}

// 이미지 한 개만 선택한 상태인지 확인
export function isImageSelected(state: EditorState) {
  const { from, to, $from } = state.selection;
  return to === from + 1 && $from.nodeAfter?.type === sourceSchema.nodes.image;
}

// 선택한 이미지 또는 커서에 바로 붙어 있는 이미지를 한 번에 삭제
export function imageDeletion(state: EditorState, backward: boolean) {
  const { empty, from, $from } = state.selection;
  if (!empty) return isImageSelected(state) ? state.tr.deleteSelection() : null;
  const adjacent = backward ? $from.nodeBefore : $from.nodeAfter;
  if (adjacent?.type !== sourceSchema.nodes.image) return null;
  const start = backward ? from - adjacent.nodeSize : from;
  return state.tr.delete(start, start + adjacent.nodeSize);
}
