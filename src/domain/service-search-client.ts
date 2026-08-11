import {
  normalizeSearchText,
  searchServices,
  type PublicServiceSearchEntry,
} from './service-search';

export interface ServiceComboboxOptions {
  input: HTMLInputElement;
  listbox: HTMLElement;
  status: HTMLElement;
  searchIndex: readonly PublicServiceSearchEntry[];
  navigate?: (url: string) => void;
  defer?: (callback: () => void) => unknown;
}

export function enhanceServiceCombobox({
  input,
  listbox,
  status,
  searchIndex,
  navigate = (url) => window.location.assign(url),
  defer = (callback) => window.setTimeout(callback, 0),
}: ServiceComboboxOptions): void {
  let results: PublicServiceSearchEntry[] = [];
  let activeIndex = -1;

  const closeList = () => {
    listbox.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    activeIndex = -1;
  };

  const setActive = (nextIndex: number) => {
    const options = [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
    if (!options.length) return;

    activeIndex = (nextIndex + options.length) % options.length;
    options.forEach((option, index) => {
      option.setAttribute('aria-selected', String(index === activeIndex));
    });

    const activeOption = options[activeIndex];
    if (!activeOption) return;
    input.setAttribute('aria-activedescendant', activeOption.id);
    activeOption.scrollIntoView({ block: 'nearest' });
  };

  const openService = (service: PublicServiceSearchEntry) => {
    navigate(`/services/${encodeURIComponent(service.slug)}/`);
  };

  const render = () => {
    const normalizedQuery = normalizeSearchText(input.value);
    results = searchServices(searchIndex, input.value);
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');
    listbox.replaceChildren();

    if (normalizedQuery.length < 2) {
      status.textContent = '';
      closeList();
      return;
    }

    status.textContent = results.length === 0
      ? 'Aucun guide trouvé. L’annuaire complet s’ouvrira avec ce terme.'
      : results.length === 1
        ? '1 guide trouvé.'
        : `${results.length} guides trouvés.`;

    if (!results.length) {
      closeList();
      return;
    }

    results.forEach((service, index) => {
      const option = listbox.ownerDocument.createElement('li');
      option.id = `project-service-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');

      const name = listbox.ownerDocument.createElement('span');
      name.className = 'result-name';
      name.textContent = service.name;
      const category = listbox.ownerDocument.createElement('span');
      category.className = 'result-category';
      category.textContent = service.category;
      option.append(name, category);
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', () => openService(service));
      listbox.append(option);
    });

    listbox.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  input.addEventListener('input', render);
  input.addEventListener('focus', () => {
    if (normalizeSearchText(input.value).length >= 2) render();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (listbox.hidden || !results.length) render();
      if (!results.length) return;

      event.preventDefault();
      if (activeIndex < 0) {
        setActive(event.key === 'ArrowDown' ? 0 : results.length - 1);
      } else {
        setActive(activeIndex + (event.key === 'ArrowDown' ? 1 : -1));
      }
      return;
    }

    if (event.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      event.preventDefault();
      openService(results[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeList();
    } else if (event.key === 'Tab') {
      closeList();
    }
  });
  input.addEventListener('blur', () => defer(closeList));
}

export function initializeServiceComboboxes(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-service-combobox]').forEach((combobox) => {
    const form = combobox.closest('form');
    const input = combobox.querySelector('[role="combobox"]');
    const listbox = combobox.querySelector('[role="listbox"]');
    const status = combobox.querySelector('[role="status"]');
    const indexElement = form?.querySelector('[data-service-search-index]');
    if (
      !(input instanceof HTMLInputElement) ||
      !(listbox instanceof HTMLElement) ||
      !(status instanceof HTMLElement) ||
      !(indexElement instanceof HTMLScriptElement)
    ) return;

    let searchIndex: PublicServiceSearchEntry[] = [];
    try {
      const candidate: unknown = JSON.parse(indexElement.textContent || '[]');
      if (Array.isArray(candidate)) searchIndex = candidate as PublicServiceSearchEntry[];
    } catch {
      searchIndex = [];
    }

    enhanceServiceCombobox({ input, listbox, status, searchIndex });
  });
}
