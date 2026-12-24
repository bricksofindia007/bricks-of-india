import { describe, it, expect } from 'vitest';
import { load } from 'cheerio';

// Guards the HTML parser the admin draft generator and the radar scripts use. A version change of the
// packages under cheerio (domutils, parse5, css-select) must keep selectors working.
describe('cheerio can load HTML and select elements', () => {
  it('removes matched elements and reads text from a selector', () => {
    const $ = load('<html><body><nav>menu</nav><div class="x"><p>Hello <b>world</b></p><script>1</script></div></body></html>');
    $('nav, script').remove();
    expect($('.x').text().replace(/\s+/g, ' ').trim()).toBe('Hello world');
    expect($('p').length).toBe(1);
    expect($('div').attr('class')).toBe('x');
  });
});
