import { WriterIcon } from "./WriterIcon";

import styles from "../Write.module.css";

import type { WriterTool, WriterToolbarProps } from "../_types/writer";

const labels: Record<WriterTool, string> = {
  heading1: "제목 1", heading2: "제목 2", heading3: "제목 3",
  bold: "굵게", italic: "기울임", strike: "취소선", link: "링크",
  bullets: "글머리 목록", numbers: "번호 목록", quote: "인용문", code: "코드 블록",
  image: "본문 이미지 추가", undo: "실행 취소", redo: "다시 실행",
};

// 마크다운 서식과 본문 이미지 삽입 도구
export function WriterToolbar({
  busy, saving, uploading, activeFormats, confirmedTool, insertMarkdown, uploadInlineImage, undo, redo, canUndo, canRedo,
}: WriterToolbarProps) {
  const imageDisabled = busy || saving || uploading;

  // 버튼 높이와 너비를 유지하면서 실행 결과 표시
  function renderIcon(tool: WriterTool) {
    return (
      <>
        <span className={styles.toolSymbol}>
          {tool === "heading1" || tool === "heading2" || tool === "heading3"
            ? "H" + tool.slice(-1)
            : <WriterIcon name={tool === "image" && uploading ? "loading" : tool} />}
        </span>
        <span className={styles.toolCheck}><WriterIcon name="check" /></span>
      </>
    );
  }

  // 선택 영역의 서식과 실행 가능한 명령을 구분해 표시
  function renderButton(tool: Exclude<WriterTool, "image">) {
    const isHistory = tool === "undo" || tool === "redo";
    const active = !isHistory && activeFormats.includes(tool);
    const disabled = busy || (tool === "undo" && !canUndo) || (tool === "redo" && !canRedo);
    return (
      <button
        className={styles.toolButton}
        type="button"
        title={labels[tool]}
        aria-label={labels[tool]}
        aria-pressed={isHistory || tool === "link" || tool === "code" ? undefined : active}
        data-active={active}
        data-confirmed={confirmedTool === tool}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={tool === "undo" ? undo : tool === "redo" ? redo : () => insertMarkdown(tool)}
      >
        {renderIcon(tool)}
      </button>
    );
  }

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="마크다운 편집 도구">
      {renderButton("heading1")}
      {renderButton("heading2")}
      {renderButton("heading3")}
      <span className={styles.toolbarSeparator} aria-hidden="true" />
      {renderButton("bold")}
      {renderButton("italic")}
      {renderButton("strike")}
      {renderButton("link")}
      <span className={styles.toolbarSeparator} aria-hidden="true" />
      {renderButton("bullets")}
      {renderButton("numbers")}
      {renderButton("quote")}
      {renderButton("code")}
      <label
        className={styles.toolButton}
        title={labels.image}
        aria-busy={uploading}
        data-disabled={imageDisabled}
        data-confirmed={confirmedTool === "image" && !uploading}
      >
        <input
          className={styles.srOnly}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label={labels.image}
          disabled={imageDisabled}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void uploadInlineImage(file);
            event.currentTarget.value = "";
          }}
        />
        {renderIcon("image")}
      </label>
      <span className={styles.toolbarEnd} />
      {renderButton("undo")}
      {renderButton("redo")}
      <span className={styles.srOnly} role="status">{confirmedTool ? labels[confirmedTool] + " 변경 완료" : ""}</span>
    </div>
  );
}
