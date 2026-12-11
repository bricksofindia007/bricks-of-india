import { describe, it, expect } from 'vitest';
import { answerBlockToShow, buildFaqSchema } from '../src/lib/answer-block';

describe('answer block', () => {
  it('a guide with no answer text shows no block', () => {
    expect(answerBlockToShow({ answer_question: 'Q?', answer_text: null })).toBeNull();
    expect(answerBlockToShow({ answer_question: null, answer_text: '   ' })).toBeNull();
    expect(answerBlockToShow({})).toBeNull();
  });

  it('an answer without a question shows the answer and no FAQ data', () => {
    const b = answerBlockToShow({ answer_question: '', answer_text: ' Short answer. ' });
    expect(b).toEqual({ question: null, answer: 'Short answer.' });
    expect(buildFaqSchema(b, 'https://bricksofindia.com/guides/x')).toBeNull();
  });

  it('a question with an answer gives FAQPage data (snapshot)', () => {
    const b = answerBlockToShow({ answer_question: 'Is LEGO cheaper in India?', answer_text: 'Often not, once duties are counted.' });
    expect(buildFaqSchema(b, 'https://bricksofindia.com/guides/x')).toMatchInlineSnapshot(`
      {
        "@context": "https://schema.org",
        "@id": "https://bricksofindia.com/guides/x#faq",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Often not, once duties are counted.",
            },
            "name": "Is LEGO cheaper in India?",
          },
        ],
      }
    `);
  });

  it('no block gives no FAQ data', () => {
    expect(buildFaqSchema(null, 'https://bricksofindia.com/guides/x')).toBeNull();
  });
});