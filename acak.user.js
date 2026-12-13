// ==UserScript==
// @name         AniList - Sort Acak
// @namespace    https://github.com/wdysln9-ux/acak
// @version      1.0.8
// @description  Adds an Acak option to AniList's native Anime and Manga sort menu.
// @author       wdysln9-ux
// @match        https://anilist.co/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const RANDOM_LABEL = 'Acak';
  const MODE_PREFIX = 'acak:random-mode:';
  const randomStates = new Map();
  const originalFetch = window.fetch.bind(window);
  let sortDropdownOpen = false;
  let sortDropdownElement = null;
  let lastPath = location.pathname;

  function supportedRoute() {
    return /^\/(?:search|browse)\/(?:anime|manga)(?:\/|$)/i.test(location.pathname);
  }

  function modeKey() {
    return MODE_PREFIX + location.pathname;
  }

  function isRandomMode() {
    try {
      return localStorage.getItem(modeKey()) === '1';
    } catch {
      return false;
    }
  }

  function setRandomMode(enabled) {
    try {
      if (enabled) localStorage.setItem(modeKey(), '1');
      else localStorage.removeItem(modeKey());
    } catch (error) {
      console.warn('[AniList Acak] Could not save sort mode:', error);
    }
  }

  function getSortGroup() {
    // Match the actual AniList Sort control, not any generic filter group.
    for (const group of document.querySelectorAll('.filter-group')) {
      const header = group.querySelector('.group-header');
      const select = group.querySelector('.el-select');
      if (header && /^sort$/i.test(header.textContent.trim()) && select) return group;
    }
    return null;
  }

  function isSortGroup(group) {
    if (!group?.classList?.contains('filter-group')) return false;
    const header = group.querySelector('.group-header');
    return !!header && /^sort$/i.test(header.textContent.trim()) &&
      !!group.querySelector('.el-select');
  }

  function getSortDropdownList() {
    // Element UI renders its dropdown in a portal under document.body,
    // not inside .el-select. Resolve the popup from the Sort control's
    // aria-controls/aria-owns relationship first.
    const group = getSortGroup();
    if (!group) return null;
    const select = group.querySelector('.el-select');
    if (!select) return null;

    const input = select.querySelector('.el-input__inner, [role="combobox"]');
    const controlledIds = [
      input?.getAttribute('aria-controls'),
      input?.getAttribute('aria-owns')
    ].filter(Boolean).flatMap(value => value.split(/\\s+/));

    for (const id of controlledIds) {
      const controlled = document.getElementById(id);
      const list = controlled?.matches('.el-select-dropdown__list')
        ? controlled
        : controlled?.querySelector('.el-select-dropdown__list');
      if (list) {
        sortDropdownElement = list.closest('.el-select-dropdown') || list;
        return list;
      }
    }

    // Fallback: only consider a currently visible Element UI popup while
    // the Sort control has just been opened. Other closed filter popups
    // are ignored; no option-label scanning is used.
    const visiblePopups = [...document.querySelectorAll('.el-select-dropdown')]
      .filter(dropdown => {
        const style = getComputedStyle(dropdown);
        return style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          dropdown.getBoundingClientRect().width > 0 &&
          dropdown.getBoundingClientRect().height > 0;
      });
    if (visiblePopups.length !== 1) return null;

    const list = visiblePopups[0].querySelector('.el-select-dropdown__list');
    if (!list) return null;
    sortDropdownElement = visiblePopups[0];
    return list;
  }

  function cacheSortDropdown() {
    getSortDropdownList();
  }

  function updateSortLabel() {
    if (!supportedRoute() || !isRandomMode()) return;
    const input = getSortGroup()?.querySelector('.el-input__inner');
    if (input && input.value !== RANDOM_LABEL) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(input, RANDOM_LABEL);
      else input.value = RANDOM_LABEL;
    }
  }

  function injectRandomOption() {
    if (!supportedRoute()) return;

    // Insert into the list owned by the Sort component itself. This runs as
    // soon as Element UI creates its dropdown, even before it is displayed.
    const list = getSortDropdownList();
    if (!list || list.querySelector('[data-acak-option="true"]')) return;

    const item = document.createElement('li');
    item.className = 'el-select-dropdown__item';
    item.dataset.acakOption = 'true';
    item.setAttribute('role', 'option');
    const span = document.createElement('span');
    span.textContent = RANDOM_LABEL;
    item.appendChild(span);
    if (isRandomMode()) item.classList.add('selected');
    list.appendChild(item);
  }

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
  }

  function stableStringify(value) {
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    if (value && typeof value === 'object') {
      return '{' + Object.keys(value).sort().map(key =>
        JSON.stringify(key) + ':' + stableStringify(value[key])
      ).join(',') + '}';
    }
    return JSON.stringify(value);
  }

  function getPageData(payload) {
    return payload?.data?.Page ?? payload?.data?.page ?? null;
  }

  function makeResponse(payload, response) {
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(payload), {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }

  function requestPage(input, init, requestBody, page) {
    const body = JSON.stringify({
      ...requestBody,
      variables: { ...requestBody.variables, page }
    });
    if (input instanceof Request) {
      return originalFetch(new Request(input.clone(), { ...init, method: 'POST', body }));
    }
    return originalFetch(input, { ...init, method: 'POST', body });
  }

  function chooseUnusedPage(state) {
    if (!state.totalPages || state.totalPages < 2) {
      state.used.add(1);
      return 1;
    }
    if (state.used.size >= state.totalPages) state.used.clear();
    const available = [];
    for (let page = 1; page <= state.totalPages; page += 1) {
      if (!state.used.has(page)) available.push(page);
    }
    const page = available[Math.floor(Math.random() * available.length)];
    state.used.add(page);
    return page;
  }

  async function readBody(input, init) {
    if (typeof init?.body === 'string') return init.body;
    if (input instanceof Request) {
      try { return await input.clone().text(); } catch { return null; }
    }
    return null;
  }

  async function randomizeGraphQL(input, init, requestBody) {
    const variables = requestBody.variables;
    if (!variables || !Number.isFinite(Number(variables.page))) {
      return originalFetch(input instanceof Request ? input.clone() : input, init);
    }

    const logicalPage = Math.max(1, Number(variables.page));
    const signatureVariables = { ...variables };
    delete signatureVariables.page;
    const stateKey = location.pathname + '|' + stableStringify(signatureVariables);

    let state = randomStates.get(stateKey);
    if (logicalPage === 1 || !state) {
      state = { used: new Set(), totalPages: 0 };
      randomStates.set(stateKey, state);
    }

    let response;
    let payload;

    // The first request discovers the filtered result count. Later pages can
    // go directly to a randomly selected physical page.
    if (!state.totalPages) {
      const probeBody = {
        ...requestBody,
        variables: { ...variables, page: 1 }
      };
      const probeInput = input instanceof Request
        ? new Request(input.clone(), { ...init, method: 'POST', body: JSON.stringify(probeBody) })
        : input;
      const probeInit = input instanceof Request
        ? undefined
        : { ...init, method: 'POST', body: JSON.stringify(probeBody) };

      response = await originalFetch(probeInput, probeInit);
      try { payload = await response.clone().json(); } catch { return response; }

      const pageData = getPageData(payload);
      const info = pageData?.pageInfo;
      const total = Number(info?.total);
      const perPage = Number(info?.perPage) || Number(variables.perPage) || 1;
      if (Number.isFinite(total) && total >= 0) {
        state.totalPages = Math.max(1, Math.ceil(total / perPage));
      } else {
        state.totalPages = 1;
      }
    }

    const actualPage = chooseUnusedPage(state);
    if (actualPage !== 1 || logicalPage !== 1 || !payload) {
      response = await requestPage(input, init, requestBody, actualPage);
      try { payload = await response.clone().json(); } catch { return response; }
    }

    const pageData = getPageData(payload);
    if (!pageData || !Array.isArray(pageData.media)) return makeResponse(payload, response);

    shuffle(pageData.media);
    if (pageData.pageInfo) {
      pageData.pageInfo.currentPage = logicalPage;
      pageData.pageInfo.hasNextPage = logicalPage < state.totalPages;
    }
    return makeResponse(payload, response);
  }

  window.fetch = async function acakFetch(input, init) {
    if (!supportedRoute() || !isRandomMode()) return originalFetch(input, init);

    const url = input instanceof Request ? input.url : String(input);
    if (!/graphql\.anilist\.co/i.test(url)) return originalFetch(input, init);

    const bodyText = await readBody(input, init);
    if (!bodyText) return originalFetch(input, init);

    let requestBody;
    try { requestBody = JSON.parse(bodyText); } catch { return originalFetch(input, init); }
    const query = typeof requestBody.query === 'string' ? requestBody.query : '';
    if (!/\bPage\b/.test(query) || !/\bmedia\s*\(/i.test(query)) {
      return originalFetch(input, init);
    }

    try {
      return await randomizeGraphQL(input, init, requestBody);
    } catch (error) {
      console.warn('[AniList Acak] Random sorting failed; using AniList response:', error);
      return originalFetch(input instanceof Request ? input.clone() : input, init);
    }
  };

  function handleSortInteraction(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const filterGroup = target.closest('.filter-group');
    if (filterGroup && isSortGroup(filterGroup)) {
      cacheSortDropdown();
      sortDropdownOpen = true;
      // The popup is rendered after the select's click handler. Retry after
      // Vue/Element UI has attached it; the observer covers later renders.
      requestAnimationFrame(injectRandomOption);
      setTimeout(injectRandomOption, 80);
      setTimeout(injectRandomOption, 220);
      return;
    }

    const item = target.closest('.el-select-dropdown__item, [role="option"]');
    if (sortDropdownOpen && item) {
      if (item.dataset.acakOption === 'true') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setRandomMode(true);
        location.reload();
        return;
      }
      // A real option was selected in the open Sort popup.
      if (item.closest('.el-select-dropdown')) {
        setRandomMode(false);
        sortDropdownOpen = false;
      }
      return;
    }

    if (event.type === 'click' && !target.closest('.el-select-dropdown')) {
      sortDropdownOpen = false;
    }
  }

  document.addEventListener('pointerdown', handleSortInteraction, true);
  document.addEventListener('click', handleSortInteraction, true);

  const observer = new MutationObserver(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      sortDropdownOpen = false;
      sortDropdownElement = null;
    }
    cacheSortDropdown();
    updateSortLabel();
    injectRandomOption();
  });

  function start() {
    if (!document.documentElement) {
      requestAnimationFrame(start);
      return;
    }
    observer.observe(document.documentElement, { childList: true, subtree: true });
    updateSortLabel();
  }

  start();
})();
