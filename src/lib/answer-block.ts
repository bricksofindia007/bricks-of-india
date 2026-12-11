// Answer block for guides and its FAQ structured data (search step 8, decision D-2026-11-30-02). Pure.

export interface AnswerFields {
  answer_question?: string | null;
  answer_text?: string | null;
}

export interface AnswerBlock {
  question: string | null;
  answer: string;
}

/** The answer block to show, or null. The block is hidden unless it has answer text. */
export function answerBlockToShow(guide: AnswerFields): AnswerBlock | null {
  const answer = guide.answer_text?.trim() ?? '';
  if (!answer) return null;
  const question = guide.answer_question?.trim() ?? '';
  return { question: question || null, answer };
}

/**
 * FAQPage structured data for the answer block. Only a question and its answer form a FAQ entry,
 * so a block without a question gets no FAQ data (null).
 */
export function buildFaqSchema(block: AnswerBlock | null, pageUrl: string): Record<string, unknown> | null {
  if (!block || !block.question) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    mainEntity: [
      {
        '@type': 'Question',
        name: block.question,
        acceptedAnswer: { '@type': 'Answer', text: block.answer },
      },
    ],
  };
}