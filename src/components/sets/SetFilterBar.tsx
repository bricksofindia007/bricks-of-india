'use client';

// The one filter bar for every list of sets: Theme, Sort by, Price, Stock, Clear.
// Used on /sets, /compare, the theme pages and /deals. Phone: two columns of equal width; from sm on, one row.
// The boxes show what the address (or the page's own state) says; a change either submits the form (a list
// whose address holds the choice) or hands the new state to the page (/deals keeps its choice behind a "#").
import { themeHref, type ThemeSort } from '@/lib/theme-paging';
import { THEMES } from '@/lib/brand';

export type BarState = { theme: string; sort: string; price: string; instock: boolean };
export type BarOption = { value: string; label: string };

interface SetFilterBarProps {
  state: BarState;
  /** Theme names, without "All themes" (added here). */
  themeOptions: BarOption[];
  /** The sorts this page offers, shared words. */
  sortOptions: BarOption[];
  /** The sort the page opens with (left out of the address). */
  defaultSort: string;
  /** Price bands, without "Any price" (added here). */
  priceOptions: BarOption[];
  /** Deals has no Stock box: every deal is in stock. */
  showStock?: boolean;
  /** Where the form goes (no-script and the default). */
  submitTo: string;
  /** Where Clear goes, for pages that keep their choice in the address. */
  clearTo?: string;
  /** Hidden fields the form carries along (for example the search text). */
  hidden?: Record<string, string>;
  /** With this, the page handles the change instead of submitting the form. */
  onChange?: (next: BarState) => void;
  /** With this, Clear resets the page's own state. */
  onClear?: () => void;
  /** When given, decides whether Clear shows (instead of "something is chosen"). */
  showClear?: boolean;
  /** A page that has no such box leaves it out: no theme, no sort, no price box. */
  hideTheme?: boolean;
  hideSort?: boolean;
  hidePrice?: boolean;
  /** The page's own boxes, drawn after Price in the same bar: each a select the form submits under its name. */
  extraSelects?: ExtraSelect[];
}

export type ExtraSelect = { name: string; label: string; value: string; options: BarOption[] };

const SELECT = 'w-full sm:w-auto border border-border rounded-lg px-3 py-2 text-sm bg-white font-body';
const LABEL = 'text-xs font-bold text-gray-500 tracking-wide';

export function SetFilterBar(p: SetFilterBarProps) {
  const { state } = p;
  const active = (!p.hideTheme && !!state.theme) || (!p.hideSort && state.sort !== p.defaultSort) || (!p.hidePrice && !!state.price) || (!!p.showStock && state.instock);

  const readForm = (form: HTMLFormElement): BarState => {
    const fd = new FormData(form);
    return {
      theme: String(fd.get('theme') ?? ''),
      sort: String(fd.get('sort') ?? p.defaultSort),
      price: String(fd.get('price') ?? ''),
      instock: !!p.showStock && fd.get('instock') === '1',
    };
  };

  const onFieldChange = (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    if (p.onChange) p.onChange(readForm(form));
    else form.requestSubmit();
  };

  return (
    // Keyed on the state: the boxes take the page's state after Back and Forward, and after any change.
    <form
      key={JSON.stringify([state, (p.extraSelects ?? []).map((x) => x.value)])}
      method="get"
      action={p.submitTo}
      autoComplete="off"
      onChange={onFieldChange}
      className="mb-6 rounded-xl border border-border bg-gray-50 p-3 sm:p-4"
    >
      {Object.entries(p.hidden ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
        {!p.hideTheme && <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sfb-theme" className={LABEL}>Theme</label>
          <select id="sfb-theme" name="theme" defaultValue={state.theme} className={`${SELECT} sm:min-w-[150px]`}>
            <option value="">All themes</option>
            {p.themeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>}

        {!p.hideSort && <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sfb-sort" className={LABEL}>Sort by</label>
          <select id="sfb-sort" name="sort" defaultValue={state.sort} className={`${SELECT} sm:min-w-[170px]`}>
            {p.sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>}

        {!p.hidePrice && <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="sfb-price" className={LABEL}>Price</label>
          <select id="sfb-price" name="price" defaultValue={state.price} className={`${SELECT} sm:min-w-[160px]`}>
            <option value="">Any price</option>
            {p.priceOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>}

        {(p.extraSelects ?? []).map((x) => (
          <div key={x.name} className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`sfb-${x.name}`} className={LABEL}>{x.label}</label>
            <select id={`sfb-${x.name}`} name={x.name} defaultValue={x.value} className={`${SELECT} sm:min-w-[160px]`}>
              {x.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
        ))}

        {p.showStock && (
          <div className="flex min-w-0 flex-col gap-1">
            <span className={LABEL}>Stock</span>
            <label className="flex h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 text-sm font-body">
              <input type="checkbox" name="instock" value="1" defaultChecked={state.instock} className="accent-[#F7A800] w-4 h-4" />
              In stock only
            </label>
          </div>
        )}

        {(p.showClear ?? active) && (p.onClear ? (
          <button
            type="button"
            onClick={p.onClear}
            className="col-span-2 sm:col-auto px-4 py-2 border border-border rounded-lg text-sm text-gray-500 hover:bg-gray-100 transition-colors font-body"
          >
            Clear
          </button>
        ) : (
          <a
            href={p.clearTo ?? p.submitTo}
            className="col-span-2 sm:col-auto px-4 py-2 border border-border rounded-lg text-sm text-gray-500 hover:bg-gray-100 transition-colors font-body text-center"
          >
            Clear
          </a>
        ))}
      </div>
      <noscript>
        <button type="submit" className="mt-3 px-5 py-2 bg-[#F7A800] text-[#0F2D6B] font-bold rounded-lg text-sm">Apply</button>
      </noscript>
    </form>
  );
}

/**
 * The bar on a theme page. The Theme box opens another theme's page (All themes opens /sets); a sort stays in the path;
 * price and stock open /sets with this theme filled in.
 */
export function ThemeFilterBar(p: {
  slug: string;
  themeName: string;
  sort: ThemeSort;
  sortOptions: BarOption[];
  priceOptions: BarOption[];
  price: string;
  instock: boolean;
}) {
  const state: BarState = { theme: p.themeName, sort: p.sort, price: p.price, instock: p.instock };
  const onChange = (next: BarState) => {
    let href: string;
    if (next.theme !== p.themeName) {
      const t = THEMES.find((x) => x.name === next.theme);
      href = t ? themeHref(t.slug) : '/sets';
    } else if (next.price !== p.price || next.instock !== p.instock) {
      const q = new URLSearchParams({ theme: p.themeName });
      if (next.price) q.set('price', next.price);
      if (next.instock) q.set('instock', '1');
      href = `/sets?${q.toString()}`;
    } else {
      href = themeHref(p.slug, { sort: next.sort as ThemeSort });
    }
    window.location.assign(href);
  };
  return (
    <SetFilterBar
      state={state}
      themeOptions={THEMES.map((t) => ({ value: t.name, label: t.name }))}
      sortOptions={p.sortOptions}
      defaultSort="year-desc"
      priceOptions={p.priceOptions}
      showStock
      submitTo="/sets"
      clearTo={`/themes/${p.slug}`}
      showClear={p.sort !== 'year-desc'}
      onChange={onChange}
    />
  );
}
