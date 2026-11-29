import { memo, useMemo } from 'react';
import { tokenize } from './tokenize';

interface CodeViewProps {
  code: string;
  className?: string;
}

/** Highlighted code. A trailing newline keeps the last line's height when the code ends in one. */
export const CodeHighlight = memo(function CodeHighlight({ code, className = '' }: CodeViewProps) {
  const tokens = useMemo(() => tokenize(code), [code]);
  return (
    <pre className={`code-view ${className}`.trim()} aria-hidden={className.includes('code-under') || undefined}>
      <code>
        {tokens.map((token, index) =>
          token.kind === 'plain' ? token.text : <span key={index} className={`tok-${token.kind}`}>{token.text}</span>,
        )}
        {code.endsWith('\n') ? ' ' : null}
      </code>
    </pre>
  );
});
