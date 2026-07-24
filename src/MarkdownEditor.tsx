import { useRef, useState, type ChangeEvent } from "react";
import { MarkdownContent } from "./MarkdownContent";

interface MarkdownEditorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  allowYoutube?: boolean;
  allowTextImport?: boolean;
}

type Edit = {
  text: string;
  selectionStart: number;
  selectionEnd: number;
};

export function MarkdownEditor({
  label,
  value,
  onChange,
  placeholder,
  allowYoutube = false,
  allowTextImport = false
}: MarkdownEditorProps) {
  const [previewing, setPreviewing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textFileRef = useRef<HTMLInputElement>(null);

  const commitEdit = ({ text, selectionStart, selectionEnd }: Edit) => {
    onChange(text);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(selectionStart, selectionEnd);
    });
  };

  const wrapSelection = (before: string, after = before, fallback = "text") => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end) || fallback;
    commitEdit({
      text: `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`,
      selectionStart: start + before.length,
      selectionEnd: start + before.length + selected.length
    });
  };

  const prefixLines = (prefix: string | ((index: number) => string)) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = value.lastIndexOf("\n", textarea.selectionStart - 1) + 1;
    const selectedEnd = textarea.selectionEnd;
    const nextBreak = value.indexOf("\n", selectedEnd);
    const end = nextBreak === -1 ? value.length : nextBreak;
    const lines = value.slice(start, end).split("\n");
    const replacement = lines
      .map((line, index) => `${typeof prefix === "function" ? prefix(index) : prefix}${line}`)
      .join("\n");
    commitEdit({
      text: `${value.slice(0, start)}${replacement}${value.slice(end)}`,
      selectionStart: start,
      selectionEnd: start + replacement.length
    });
  };

  const insertYoutube = () => {
    const url = window.prompt("Paste a YouTube video URL");
    if (!url?.trim()) return;
    const textarea = textareaRef.current;
    const position = textarea?.selectionStart ?? value.length;
    const leadingBreak = position > 0 && value[position - 1] !== "\n" ? "\n\n" : "";
    const directive = `${leadingBreak}{{youtube: ${url.trim()}}}\n\n`;
    commitEdit({
      text: `${value.slice(0, position)}${directive}${value.slice(position)}`,
      selectionStart: position + directive.length,
      selectionEnd: position + directive.length
    });
  };

  const importText = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    onChange((await file.text()).slice(0, 100000));
    event.target.value = "";
  };

  return (
    <div className="markdown-editor ds-field ds-field--full">
      <div className="markdown-editor__heading">
        <span className="ds-field__label">{label}</span>
        <span className="markdown-editor__hint">Markdown supported</span>
      </div>
      <div className="markdown-editor__surface">
        <div className="markdown-editor__toolbar" role="toolbar" aria-label={`${label} formatting`}>
          <button type="button" onClick={() => prefixLines("## ")} disabled={previewing} aria-label="Heading">
            Heading
          </button>
          <button type="button" onClick={() => wrapSelection("**")} disabled={previewing} aria-label="Bold">
            <strong>B</strong>
          </button>
          <button type="button" onClick={() => wrapSelection("_")} disabled={previewing} aria-label="Italic">
            <em>I</em>
          </button>
          <button type="button" onClick={() => prefixLines("- ")} disabled={previewing} aria-label="Bulleted list">
            • List
          </button>
          <button type="button" onClick={() => prefixLines((index) => `${index + 1}. `)} disabled={previewing} aria-label="Numbered list">
            1. List
          </button>
          <button type="button" onClick={() => wrapSelection("[", "](https://)", "link text")} disabled={previewing} aria-label="Link">
            Link
          </button>
          {allowYoutube && (
            <button type="button" onClick={insertYoutube} disabled={previewing} aria-label="Insert YouTube video">
              YouTube
            </button>
          )}
          {allowTextImport && (
            <>
              <button type="button" onClick={() => textFileRef.current?.click()} disabled={previewing} aria-label="Import text file">
                Import text
              </button>
              <input
                ref={textFileRef}
                className="markdown-editor__file-input"
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                onChange={(event) => void importText(event)}
                tabIndex={-1}
              />
            </>
          )}
          <span className="markdown-editor__toolbar-spacer" />
          <button
            type="button"
            className={previewing ? "is-active" : ""}
            onClick={() => setPreviewing((current) => !current)}
            aria-pressed={previewing}
          >
            {previewing ? "Continue editing" : "Preview"}
          </button>
        </div>
        {previewing ? (
          <div className="markdown-editor__preview" role="region" aria-label={`${label} preview`}>
            {value ? <MarkdownContent>{value}</MarkdownContent> : <span>Nothing to preview yet.</span>}
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            className="markdown-editor__textarea"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            rows={12}
            maxLength={allowTextImport ? 100000 : 20000}
          />
        )}
      </div>
      <span className="markdown-editor__footer">
        {value.length.toLocaleString()} / {(allowTextImport ? 100000 : 20000).toLocaleString()} characters
      </span>
    </div>
  );
}
