// ==UserScript==
// @name         AniList - Sort Acak
// @namespace    https://github.com/wdysln9-ux/acak
// @version      1.0.0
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
    for (const group of document.querySelectorAll('.filter-group')) {
      const heading = group.querySelector('.group-header');
      if (heading && heading.textContent.trim().toLowerCase() === 'sort') return group;
    }
    return null;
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
    if (!sortDropdownOpen || !supportedRoute()) return;
    const lists = document.querySelectorAll('.el-select-dropdown__list');
    for (const list of lists) {
      if (list.querySelector('[data-ac ak-option]')) continue;
      const item = document.createElement('li');
      item.className = 'el-select-dropdown__item';
      item.dataset.acakOption = 'true';
      item.setAttribute('role', 'option');
      const span = document.createElement('span');
      span.textContent = RANDOM_LABEL;
      item.appendChild(span);
      if (isRandomMode()) item.classList.add('is-selected');
      list.appendChild(item);
    }
  }

  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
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

  function makeRequestWithBody(input, init, bodyText) {
    if (input instanceof Request) {
      return originalFetch(new Request(input, { ...init, method: 'POST', body: bodyText }));
    }
    return originalFetch(input, { ...init, method: 'POST', body: bodyText });
  }

  function chooseUnusedPage(state) {
    if (!state.totalPages || state.totalPages < 2) return 1;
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
    if (init?.body && typeof init.body === 'string') return init.body;
    if (input instanceof Request) {
      try { return await input.clone().text(); } catch { return null; }
    }
    return null;
  }

  async function randomizeGraphQL(input, init, bodyText, requestBody) {
    const variables = requestBody.variables;
    if (!variables || !Number.isFinite(Number(variables.page))) return originalFetch(input, init);

    const logicalPage = Math.max(1, Number(variables.page));
    const signatureVariables = { ...variables };
    delete signatureVariables.page;
    const stateKey = location.pathname + '|' + stableStringify(signatureVariables);
    let state = randomStates.get(stateKey);

    if (logicalPage === 1 || !state) {
      state = { used: new Set(), totalPages: 0 };
      randomStates.set(stateKey, state);
    }

    const firstResponse = await originalFetch(input, init);
    let firstPayload;
    try { firstPayload = await firstResponse.clone().json(); } catch { return firstResponse; }

    const firstPage = getPageData(firstPayload);
    const firstInfo = firstPage?.pageInfo;
    const total = Number(firstInfo?.total);
    const perPage = Number(firstInfo?.perPage) || Number(variables.perPage) || 1;
    if (Number.isFinite(total) && total >= 0) {
      state.totalPages = Math.max(1, Math.ceil(total / perPage));
    }

    // Page one is used to discover the filtered result count. Then choose a
    // random physical page while keeping AniList's logical pagination intact.
    let actualPage;
    if (logicalPage === 1) {
      actualPage = chooseUnusedPage(state);
    } else {
      if (!state.totalPages) return firstResponse;
      actualPage = chooseUnusedPage(state);
    }

    let payload = firstPayload;
    let response = firstResponse;

    if (actualPage !== logicalPage) {
      const nextVariables = { ...variables, page: actualPage };
      const nextBody = { ...requestBody, variables: nextVariables };
      response = await makeRequestWithBody(input, init, JSON.stringify(nextBody));
      try { payload = await response.clone().json(); } catch { return response; }
    } else {
      state.used.add(actualPage);
    }

    const pageData = getPageData(payload);
    if (!pageData || !Array.isArray(pageData.media)) return makeResponse(payload, response);

    shuffle(pageData.media);
    if (pageData.pageInfo) {
      pageData.pageInfo.currentPage = logicalPage;
      if (state.totalPages) pageData.pageInfo.hasNextPage = logicalPage < state.totalPages;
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
      return await randomizeGraphQL(input, init, bodyText, requestBody);
    } catch (error) {
      console.warn('[AniList Acak] Random sorting failed; using AniList response:', error);
      return originalFetch(input, init);
    }
  };

  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const group = target.closest('.filter-group');
    if (group && group === getSortGroup()) {
      sortDropdownOpen = true;
      requestAnimationFrame(injectRandomOption);
      return;
    }

    const item = target.closest('.el-select-dropdown__item');
    if (sortDropdownOpen && item) {
      if (item.dataset.acakOption === 'true') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setRandomMode(true);
        location.reload();
        return;
      }
      // A native sort option was chosen: hand control back to AniList.
      setRandomMode(false);
      sortDropdownOpen = false;
      return;
    }

    if (!target.closest('.el-select-dropdown')) sortDropdownOpen = false;
  }, true);

  const observer = new MutationObserver(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      sortDropdownOpen = false;
    }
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
