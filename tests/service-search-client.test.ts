import { describe, expect, it } from 'vitest';
import { enhanceServiceCombobox } from '../src/domain/service-search-client';
import type { PublicServiceSearchEntry } from '../src/domain/service-search';

type Listener = (event: FakeEvent) => void;

class FakeEvent {
  defaultPrevented = false;

  constructor(readonly key = '') {}

  preventDefault() {
    this.defaultPrevented = true;
  }
}

class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly listeners = new Map<string, Listener[]>();
  readonly ownerDocument: { createElement: () => FakeElement };
  hidden = true;
  id = '';
  className = '';
  textContent = '';
  value = '';

  constructor(ownerDocument?: { createElement: () => FakeElement }) {
    this.ownerDocument = ownerDocument ?? { createElement: () => new FakeElement(this.ownerDocument) };
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  emit(type: string, event = new FakeEvent()) {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    return event;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string) {
    this.attributes.delete(name);
  }

  replaceChildren() {
    this.children.length = 0;
  }

  append(...elements: FakeElement[]) {
    this.children.push(...elements);
  }

  querySelectorAll(selector: string) {
    return selector === '[role="option"]'
      ? this.children.filter((child) => child.getAttribute('role') === 'option')
      : [];
  }

  scrollIntoView() {
    // Observable only in a browser; keyboard state is asserted through ARIA below.
  }
}

const searchIndex: PublicServiceSearchEntry[] = [
  { slug: 'toiture', name: 'Toiture', category: 'Habitation', searchTerms: ['toit'] },
  { slug: 'toit-vegetal', name: 'Toit végétal', category: 'Enveloppe', searchTerms: ['toiture verte'] },
];

describe('service search combobox behavior', () => {
  it('announces results and navigates the active canonical service with arrows and Enter', () => {
    const input = new FakeElement();
    const listbox = new FakeElement();
    const status = new FakeElement();
    const destinations: string[] = [];

    enhanceServiceCombobox({
      input: input as unknown as HTMLInputElement,
      listbox: listbox as unknown as HTMLElement,
      status: status as unknown as HTMLElement,
      searchIndex,
      navigate: (url) => destinations.push(url),
      defer: (callback) => callback(),
    });

    input.value = 'toit';
    input.emit('input');

    expect(listbox.hidden).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(status.textContent).toBe('2 guides trouvés.');
    expect(listbox.children).toHaveLength(2);

    const arrowDown = input.emit('keydown', new FakeEvent('ArrowDown'));
    expect(arrowDown.defaultPrevented).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe('project-service-option-0');
    expect(listbox.children[0]?.getAttribute('aria-selected')).toBe('true');

    input.emit('keydown', new FakeEvent('Enter'));
    expect(destinations).toEqual(['/services/toiture/']);
  });

  it('reopens after Escape and maps an initial ArrowUp to the final result before Tab closes', () => {
    const input = new FakeElement();
    const listbox = new FakeElement();
    const status = new FakeElement();

    enhanceServiceCombobox({
      input: input as unknown as HTMLInputElement,
      listbox: listbox as unknown as HTMLElement,
      status: status as unknown as HTMLElement,
      searchIndex,
      navigate: () => undefined,
      defer: (callback) => callback(),
    });

    input.value = 'toit';
    input.emit('input');
    input.emit('keydown', new FakeEvent('Escape'));
    expect(listbox.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    input.emit('keydown', new FakeEvent('ArrowUp'));
    expect(listbox.hidden).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe('project-service-option-1');

    input.emit('keydown', new FakeEvent('Tab'));
    expect(listbox.hidden).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});
