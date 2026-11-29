import { useRef, type KeyboardEvent, type UIEvent } from 'react';
import { CodeHighlight } from './CodeView';

interface CodeEditorProps {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onRun: () => void;
}

function isRunChord(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
  return event.key === 'Enter' && (event.ctrlKey || event.metaKey);
}

/** A plain textarea over the highlighted code: the colours show through, typing stays native. */
export function CodeEditor({ value, label, onChange, onRun }: CodeEditorProps) {
  const underRef = useRef<HTMLDivElement>(null);
  const onScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    const under = underRef.current;
    if (!under) return;
    under.scrollTop = event.currentTarget.scrollTop;
    under.scrollLeft = event.currentTarget.scrollLeft;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isRunChord(event)) return;
    event.preventDefault();
    onRun();
  };
  return (
    <div className="code-editor">
      <div className="code-editor-under" ref={underRef}>
        <CodeHighlight code={value} className="code-under" />
      </div>
      <textarea
        className="code-editor-input"
        aria-label={label}
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        onChange={(event) => onChange(event.target.value)}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
