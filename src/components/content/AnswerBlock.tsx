import type { AnswerBlock } from '@/lib/answer-block';

/** The short direct answer shown at the top of a guide. Renders nothing when there is no answer. */
export function AnswerBlockView({ block }: { block: AnswerBlock | null }) {
  if (!block) return null;
  return (
    <section aria-label="Short answer" className="mb-8 border-l-4 border-primary pl-4">
      {block.question && <h2 className="font-heading text-dark text-xl mb-2">{block.question}</h2>}
      <p className="text-gray-800 leading-relaxed">{block.answer}</p>
    </section>
  );
}