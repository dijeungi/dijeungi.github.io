import styles from "../Write.module.css";

import type { Node } from "@tiptap/pm/model";
import type { NodeView } from "@tiptap/pm/view";

// 읽기 전용 이미지 박스 아래에 본문과 독립적으로 편집하는 설명란 생성
export function createImageView(node: Node): NodeView {
  const dom = document.createElement("span");
  dom.className = styles.imageSpace;
  dom.contentEditable = "false";
  const card = document.createElement("span");
  card.className = styles.imageCard;
  const source = document.createElement("span");
  source.className = styles.imageSource;
  const name = document.createElement("span");
  name.className = styles.imageName;
  const size = document.createElement("span");
  size.className = styles.imageSize;
  const suffix = document.createElement("span");
  source.append("![", name, size, suffix);
  const caption = document.createElement("textarea");
  caption.className = styles.captionInput;
  caption.placeholder = "이미지 설명을 입력하세요 (선택)";
  caption.rows = 1;
  caption.maxLength = 500;
  card.append(source);
  dom.append(card, caption);

  // 한글 조합과 커서를 유지하면서 외부 수정과 실행 취소 반영
  function update(next: Node) {
    if (next.type !== node.type) return false;
    const { index, breaks, raw, labelEnd, caption: title } = next.attrs;
    dom.dataset.imageIndex = String(index);
    dom.dataset.breaks = String(breaks);
    card.title = raw;
    name.textContent = raw.slice(2, labelEnd);
    size.dataset.imageSize = name.textContent ? "named" : "empty";
    suffix.textContent = raw.slice(labelEnd);
    caption.dataset.captionIndex = String(index);
    caption.setAttribute("aria-label", `이미지 ${index + 1} 설명`);
    if (caption.value !== title) caption.value = title;
    return true;
  }

  update(node);
  return { dom, update, stopEvent: event => event.target === caption };
}
