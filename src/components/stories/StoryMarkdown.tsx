import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { headingId } from '@/lib/brick-stories';

function textOf(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return textOf((node as React.ReactElement<{ children?: React.ReactNode }>).props.children);
  }
  return '';
}

/** Story body: H2s carry the ids the contents list links to, and wide tables scroll sideways on phones. */
export function StoryMarkdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h2: ({ children }) => (
          <h2 id={headingId(textOf(children))} className="scroll-mt-24">
            {children}
          </h2>
        ),
        table: ({ children }) => (
          <div className="overflow-x-auto -mx-4 px-4" tabIndex={0} role="region" aria-label="Table, scrolls sideways">
            <table className="min-w-[36rem]">{children}</table>
          </div>
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
