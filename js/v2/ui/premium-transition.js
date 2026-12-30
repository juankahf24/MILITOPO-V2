/* MILITOPO · Entrada y cambios de pantalla. */
(() => {
  'use strict';
  if (globalThis.MILITOPO_TRANSITION) return;
  // One display-mode flag for every entry document, including the runner.
  const standalone = matchMedia('(display-mode: standalone)');
  const syncDisplayMode = () => document.documentElement.classList.toggle('militopo-pwa-standalone', standalone.matches || navigator.standalone === true);
  syncDisplayMode();
  // This script runs in the head, before the destination has a body to paint.
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let incoming;
  try {
    const handoff = JSON.parse(sessionStorage.getItem('militopo_screen_handoff'));
    if (handoff?.url === location.href && Date.now() - handoff.time < 60000) incoming = handoff;
  } catch (_) {}
  const canvas = document.documentElement;
  const welcomeEntry = typeof incoming?.welcome?.name === 'string';
  const orientationEntry = incoming?.orientation === true;
  if (welcomeEntry) canvas.classList.add('mp-welcome-canvas');
  if (orientationEntry) canvas.classList.add('mp-orientation-canvas');
  if (incoming?.inline && !reduced()) canvas.classList.add('mp-cross-hold');
  standalone.addEventListener?.('change', syncDisplayMode);
  addEventListener('pageshow', syncDisplayMode);
  const CONFIG = Object.freeze({minimumMs:1450, exitMs:230, backgroundMs:110, lettersMs:1120, timeoutMs:30000});
  const base = new URL('../../../', document.currentScript.src);
  const animations = new WeakMap();
  let entryKind = 'local';
  let active = null;
  let pendingButton = null;

  function lockButton(button) {
    const disabled = button.disabled;
    const busy = button.getAttribute('aria-busy');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return () => {
      button.disabled = disabled;
      if (busy === null) button.removeAttribute('aria-busy');
      else button.setAttribute('aria-busy', busy);
    };
  }

  async function runInline(button, task) {
    if (active || pendingButton) return false;
    const stop = lockButton(button);
    pendingButton = {stop};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('La carga está tardando demasiado. Vuelve a intentarlo.')), CONFIG.timeoutMs);
    try {
      await untilAborted(controller.signal, task(controller.signal));
      return true;
    } finally {
      clearTimeout(timer);
      stop();
      pendingButton = null;
    }
  }

  // Only an inline change of mode needs a native snapshot. In particular,
  // pageswap/skipTransition can arrive too late in WebKit to prevent a
  // second image of the login or the branch selector over our own cover.
  let nativeTransition;
  function retainModeFrame() {
    if (reduced() || nativeTransition) return;
    nativeTransition = document.createElement('style');
    nativeTransition.textContent = '@view-transition{navigation:auto}';
    document.head.append(nativeTransition);
  }
  if (incoming?.inline) retainModeFrame();
  addEventListener('pageswap', event => {
    if (!pendingButton?.leaving || reduced()) event.viewTransition?.skipTransition();
  });
  let retainedFrame = false;
  addEventListener('pagereveal', event => {
    retainedFrame = Boolean(event.viewTransition && canvas.classList.contains('mp-cross-hold') && !reduced());
    if (!retainedFrame) event.viewTransition?.skipTransition();
  });
  const revealDocument = () => {
    retainedFrame = false;
    nativeTransition?.remove();
    nativeTransition = null;
    canvas.classList.remove('mp-cross-hold');
  };

  function untilAborted(signal, promise) {
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      if (signal.aborted) { reject(signal.reason); return; }
      signal.addEventListener('abort', abort, {once:true});
      Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  }

  function delay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return; }
      const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
      function cancel() { clearTimeout(timer); reject(signal.reason); }
      signal.addEventListener('abort', cancel, {once:true});
    });
  }

  // Solo el acabado visual tiene un presupuesto. El acceso y los datos siguen siendo obligatorios.
  async function artwork(job, signal, ms) {
    let timer;
    try {
      await untilAborted(signal, Promise.race([job, new Promise(done => {
        timer = setTimeout(done, reduced() ? 0 : ms);
      })]));
    } finally { clearTimeout(timer); }
  }

  function waitFor(test, signal) {
    return new Promise((resolve, reject) => {
      let frame = 0;
      const observer = new MutationObserver(() => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; check(); });
      });
      const poll = setInterval(check, 100);
      function finish(fn, result) {
        observer.disconnect();
        cancelAnimationFrame(frame);
        clearInterval(poll);
        signal.removeEventListener('abort', cancel);
        fn(result);
      }
      function cancel() { finish(reject, signal.reason); }
      function check() {
        try { const result = test(); if (result) finish(resolve, result); }
        catch (error) { finish(reject, error); }
      }
      observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, attributeFilter:['class','hidden','aria-hidden']});
      signal.addEventListener('abort', cancel, {once:true});
      if (signal.aborted) cancel(); else check();
    });
  }

  // Two animation frames leave one rendering opportunity between the change and the next action.
  const painted = signal => untilAborted(signal, new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  async function fade(node, to, duration, signal) {
    if (signal.aborted) throw signal.reason;
    const from = Number(getComputedStyle(node).opacity);
    if (from === to || reduced() || !duration || !node.animate) {
      node.style.opacity = String(to);
      return;
    }
    const fx = node.animate([{opacity:from}, {opacity:to}], {duration, easing:'ease-in-out', fill:'both'});
    try {
      await untilAborted(signal, fx.finished);
      node.style.opacity = String(to);
    }
    finally { fx.cancel(); }
  }
 const letters=word=>[...word].map((letter,index)=>`<span style="--letter:${index}" aria-hidden="true">${letter}</span>`).join('');
 const logo='<svg class="mp-mountain-mark" viewBox="0 0 440 150" aria-hidden="true"><defs><linearGradient id="mpMountainLight" x1="0" y1="0" x2="0.6" y2="1"><stop stop-color="#F3D787"/><stop offset="1" stop-color="#D8B45F"/></linearGradient></defs><path d="M3 145 111 52l37 30L223 3l94 94 25-18 95 66-98-35-22 10-94-91-72 79-41-32-72 61Z" fill="url(#mpMountainLight)"/><path d="m223 29-19 58 16-9-30 50 39-24-8 26 72 13-47-55 7 27-30-61 7 12ZM111 76l-14 41 20-12-8 24 37-21-23-13ZM342 101l-7 14 26 20-9-18 38 22Z" fill="#283525"/></svg>';

  // Reutilizar el PNG transparente del selector en todas las rutas de entrada.
  const brandUrl = new URL("orientacion/assets/militopo-logo.png", base).href;

  function mount({kind, splash=false, entering=false, welcome=null, orientation=false, modeEntry=false}) {
    const root = document.createElement('dialog');
    root.id = 'mpPremiumTransition';
    root.setAttribute('aria-label', splash ? 'Cargando MILITOPO' : 'Cambio de pantalla');
    root.setAttribute('aria-modal', 'true');
    root.tabIndex = -1;

    root.style.opacity = entering ? '0' : '1';
    const scene = document.createElement('div');
    scene.className = 'mp-transition-scene';
    scene.setAttribute('aria-hidden', 'true');
    const content = document.createElement('div');
    content.className = 'mp-transition-content';
    content.innerHTML = splash ? `${logo}<div class="mp-loader-copy"><div class="mp-loader-brackets"><div class="mp-loader-word" aria-label="MILITOPO">${letters('MILITOPO')}</div><div class="mp-loader-line"></div><div class="mp-loader-word is-loading" aria-label="CARGANDO">${letters('CARGANDO')}</div></div><div class="mp-loader-progress" role="progressbar" aria-label="Cargando MILITOPO"></div><p class="mp-loader-status" role="status" aria-live="polite"></p><div class="mp-loader-actions"></div></div>` :
      `<div class="mp-loader-copy"><p class="mp-loader-status" role="status" aria-live="polite"></p><div class="mp-loader-actions"></div></div>`;
    if (!splash && !welcome) {
      root.classList.add('mp-screen-change');
      if (orientation) {
        root.classList.add('mp-orientation');
        root.setAttribute('aria-label','Entrando en Orientación');
      }
      const badge = document.createElement('img');
      badge.className = 'mp-loading-logo';
      badge.alt = '';
      badge.width = badge.height = 1254;
      badge.fetchPriority = 'high';
      badge.onerror = () => badge.remove();
      badge.src = brandUrl;
      content.querySelector('.mp-loader-copy').prepend(badge);
    }
    if (splash) { scene.style.opacity = '1'; root.append(scene); }
    if (welcome) {
      root.classList.add('mp-welcome');
      root.setAttribute('aria-label', 'Bienvenida');
      content.classList.add('mp-welcome-content');
      const title = document.createElement('div');
      title.className = 'mp-welcome-title';
      title.setAttribute('role', 'status');
      const hello = document.createElement('span');
      hello.textContent = welcome.name ? 'Hola,' : 'Hola';
      const name = document.createElement('strong');
      name.textContent = welcome.name;
      title.append(hello, name);
      content.prepend(title);
    }
    root.append(content);
    // The retained frame covers the incoming mode. Only mount its dialog if an error needs interaction.
    if (!modeEntry) document.body.append(root);
    root.addEventListener('cancel', event => event.preventDefault());
    root.addEventListener('wheel', event => event.preventDefault(), {passive:false});
    const state = {root, scene, content, kind, splash, welcome, orientation, promise:null, resolve:null, controller:null, timer:0, leaving:false, entryPending:Boolean(kind)};
    state.promise = new Promise(resolve => { state.resolve = resolve; });
    active = state;
    if (welcome || orientation) {
      // A single fixed surface avoids switching compositing layers while iOS
      // is resizing the viewport around its keyboard.
      root.setAttribute('open', '');
      if (!entering || orientation) guardFocus(state);
    } else if (modeEntry) {
      // pagereveal precedes the first animation frame. With no retained frame,
      // keep the entry status accessible until the authenticated view is ready.
      requestAnimationFrame(() => {
        if (active !== state || retainedFrame || root.isConnected) return;
        root.setAttribute('open', '');
        document.body.append(root);
        guardFocus(state);
      });
    } else activateModal(state);
    return state;
  }

  function activateModal(state) {
    const {root} = state;
    if (root.showModal) {
      root.removeAttribute('open');
      root.showModal();
    } else {
      root.setAttribute('open', '');
      root.setAttribute('role', 'dialog');
      guardFocus(state);
    }
    root.focus({preventScroll:true});
  }

  function guardFocus(state) {
    if (state.guard) return;
    const {root} = state;
    state.guard = event => {
      if (!root.contains(event.target)) (root.querySelector('button') || root).focus({preventScroll:true});
    };
    document.addEventListener('focusin', state.guard);
    root.focus({preventScroll:true});
  }

  function startWelcome(state) {
    state.welcome.start = performance.now();
    state.root.classList.add('is-welcome-ready');
  }

  // Let the keyboard and its accessory bar retire on the original login screen.
  // Authentication can run concurrently with the viewport settling.
  const viewportGeometry = viewport => [viewport.width, viewport.height, viewport.offsetTop, viewport.offsetLeft,
    viewport.scale, document.documentElement.clientHeight, window.scrollY].join('/');
  let loginViewportReady;
  function finishLogin() {
    loginViewportReady = null;
    canvas.classList.remove('mp-login-lock');
  }
  function prepareLogin() {
    canvas.classList.add('mp-login-lock');
    const field = document.activeElement;
    if (field?.matches("input,textarea")) field.blur();
    const viewport = window.visualViewport;
    if (!viewport || !matchMedia("(pointer: coarse)").matches) {
      loginViewportReady = Promise.resolve();
      return;
    }
    loginViewportReady = new Promise(resolve => {
      const began = performance.now();
      let previous = "", changed = began;
      function sample(now) {
        const geometry = viewportGeometry(viewport);
        if (geometry !== previous) { previous = geometry; changed = now; }
        const full = viewport.height * viewport.scale >= document.documentElement.clientHeight - 3 &&
          (viewport.scale > 1.02 || Math.abs(viewport.offsetTop) <= 2);
        if ((full && now - began >= 450 && now - changed >= 180) || now - began >= 2200) resolve(geometry);
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
  }

  // The keyboard may send a final resize after blur, especially with
  // password autofill. Keep the opaque surface while the next layout settles.
  async function stableFrame(signal) {
    const viewport = window.visualViewport;
    const limit = performance.now() + 550;
    let before;
    do {
      before = viewport && viewportGeometry(viewport);
      await painted(signal);
    } while (viewport && before !== viewportGeometry(viewport) && performance.now() < limit);
  }

  function configureLogout(state, arriving) {
    state.logout = true;
    state.root.classList.add('mp-signing-out');
    state.root.classList.toggle('mp-returning', arriving);
    state.root.setAttribute('aria-label','Cerrando sesión en MILITOPO');
  }

  async function coverReady(state, signal) {
    if (state.orientation && !state.leaving) {
      const img = state.root.querySelector('.mp-loading-logo');
      if (img?.decode) await artwork(img.decode().catch(()=>{}), signal, 550);
      // Avoid moving the title when an offline or very late logo arrives.
      if (img && !img.naturalWidth) img.remove();
      await painted(signal);
      state.root.classList.add('is-orientation-ready');
      return;
    }
    if (!state.welcome || state.leaving) return;
    await painted(signal);
    guardFocus(state);
    if (!state.root.classList.contains('is-welcome-ready')) startWelcome(state);
  }

  function release(state, result) {
    if (active !== state) return;
    active = null;
    clearTimeout(state.timer);
    state.controller?.abort();
    if (state.guard) document.removeEventListener('focusin', state.guard);
    if (!state.welcome && !state.orientation && state.root.open && state.root.close) state.root.close();
    state.root.remove();
    if (state.welcome) finishLogin();
    canvas.classList.remove('mp-welcome-canvas','mp-orientation-canvas');
    revealDocument();
    if (result.ok && result.value?.id === 'militopoOrientationModes') {
      // Announce the page, without momentarily outlining a choice the user
      // hasn't made. Tab still reaches the first action with its focus ring.
      const heading = result.value.querySelector('#morModeHeading');
      if (heading) heading.tabIndex = -1;
      (heading || result.value.querySelector('[data-mor-choice]'))?.focus({preventScroll:true});
    }
    state.resolve(result);
  }

  function newAttempt(state) {
    clearTimeout(state.timer);
    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;
    state.timer = setTimeout(() => controller.abort(new Error('La carga está tardando más de lo esperado. Puedes reintentar o volver.')), CONFIG.timeoutMs);
    state.root.classList.remove('has-error');
    state.root.querySelector('.mp-loader-actions').replaceChildren();
    const status = state.root.querySelector('.mp-loader-status');
    if (state.splash || state.welcome) status.replaceChildren();
    else {
      const name = document.createElement('strong');
      name.textContent = 'MILITOPO';
      status.replaceChildren(state.logout ? 'Cerrando sesión' : state.orientation ? 'Entrando en Orientación' : 'Cargando ', name);
    }
    return controller.signal;
  }

  function showError(state, error, retry) {
    clearTimeout(state.timer);
    state.root.style.opacity = '1';
    if (!state.root.isConnected) {
      document.body.append(state.root);
      activateModal(state);
    }
    if (state.welcome || state.orientation) guardFocus(state);
    state.root.classList.add('has-error');
    revealDocument();
    state.root.querySelector('.mp-loader-copy').style.opacity = '1';
    state.root.querySelector('.mp-loader-status').textContent = error?.message || 'No se pudo completar la carga.';
    const actions = state.root.querySelector('.mp-loader-actions');
    actions.replaceChildren();
    for (const [label, action] of [['REINTENTAR', retry], ['VOLVER', () => release(state, {ok:false, cancelled:true})]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = action;
      actions.append(button);
    }
    actions.firstElementChild.focus({preventScroll:true});
  }

  // Only the document that will display the destination creates the moving landscape.
  async function playScene(state, signal) {
    const {scene, root} = state;
    let image = scene.querySelector('img');
    if (!image || (image.complete && !image.naturalWidth)) {
      const picture = document.createElement('picture');
      picture.className = 'mp-transition-bg';
      const portrait = document.createElement('source');
      portrait.media = '(orientation: portrait)';
      portrait.srcset = new URL('assets/transition/militopo-portrait.webp', base).href;
      image = document.createElement('img');
      image.alt = '';
      image.fetchPriority = 'high';
      picture.append(portrait, image);
      const light = document.createElement('div');
      light.className = 'mp-transition-light';
      scene.replaceChildren(picture, light);
      image.src = new URL('assets/transition/militopo-landscape.webp', base).href;
    }
    // Allow <picture> to select its source, including after a rotation during loading.
    try {
      if (image.decode) {
        try { await artwork(image.decode(), signal, 420); }
        catch (error) {
          if (signal.aborted) throw error;
          await painted(signal);
          await artwork(image.decode(), signal, 420);
        }
      } else if (!image.complete) {
        await artwork(new Promise((resolve,reject) => { image.onload = resolve; image.onerror = reject; }), signal, 420);
      }
      if (image.naturalWidth) await fade(scene, 1, 0, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      // Artwork is optional offline. Keep the same mark and progress animation over the solid surface.
      scene.style.opacity = '0';
    }
    root.classList.add('has-backdrop');
    await delay(reduced() ? 0 : CONFIG.backgroundMs, signal);
    root.classList.add('has-content');
    if (!reduced()) await delay(CONFIG.lettersMs, signal);
  }

  // CSS backgrounds are not covered by DOM readiness. Warm the visible destination artwork before the exit.
  async function settleView(view, signal) {
    const urls = new Set();
    const surfaces = [document.body, view, ...document.querySelectorAll('.mor-mode-panel,.mpp-r3-hero,.runner-head,.mpp-r3-header,.dashboard-highlight,.m2-auth-hero')];
    for (const node of surfaces) {
      if (!node?.getBoundingClientRect) continue;
      const box = node.getBoundingClientRect();
      if (!box.width || !box.height || box.top >= innerHeight || box.bottom <= 0) continue;
      for (const match of getComputedStyle(node).backgroundImage.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        const url = new URL(match[1], document.baseURI);
        if (url.origin === location.origin) urls.add(url.href);
      }
    }
    const jobs = [...urls].map(url => {
      const image = new Image();
      image.src = url;
      return image.decode?.();
    });
    if (document.fonts) jobs.push(document.fonts.ready);
    const picker = view?.id === 'militopoOrientationModes';
    if (picker) {
      for (const img of view.querySelectorAll('img.mor-logo,img.mor-scenery')) {
        if (img.decode) jobs.push(img.decode());
      }
    }
    await artwork(Promise.allSettled(jobs), signal, picker ? 750 : 340);
    await painted(signal);
  }

  async function present(state, task) {
    const signal = newAttempt(state);
    state.entryPending = Boolean(state.kind);
    state.root.querySelector('.mp-loader-copy').style.removeProperty('opacity');
    try {
      if (!state.splash && state.root.isConnected) {
        await fade(state.root, 1, state.welcome ? 230 : 120, signal);
        if (!state.orientation) {
          await coverReady(state, signal);
          await painted(signal);
        }
      }
      state.intro = state.splash ? Promise.all([
        playScene(state, signal), delay(reduced() ? 0 : CONFIG.minimumMs, signal)
      ]) : state.welcome ? delay(Math.max(0, (reduced() ? 0 : 1320) - (performance.now() - state.welcome.start)), signal)
        : state.orientation ? coverReady(state, signal).then(() => delay(reduced() ? 0 : 660, signal)) : Promise.resolve();
      const ready = Promise.resolve().then(() => task(signal)).then(async view => {
        if (signal.aborted) throw signal.reason;
        state.entryPending = false;
        await settleView(view, signal);
        return view;
      });
      const [view] = await untilAborted(signal, Promise.all([ready, state.intro]));
      if (state.leaving) return;
      if (state.welcome || state.orientation) {
        canvas.classList.remove('mp-welcome-canvas','mp-orientation-canvas');
        if (state.welcome) finishLogin();
        await stableFrame(signal);
      }
      if (state.root.isConnected && !retainedFrame) {
        await fade(state.root, 0, state.logout || state.orientation || state.welcome ? 260 : state.splash ? CONFIG.exitMs : 165, signal);
      }
      release(state, {ok:true, value:view});
    } catch (error) {
      if (active === state && state.controller.signal === signal && !state.leaving && !state.suspended) {
        state.controller.abort();
        state.content.style.removeProperty('opacity');
        showError(state, error, () => { void present(state, task); });
      }
    }
  }

  async function navigate(target, {replace=false, beforeLeave, button, welcome=null, logout=false, retry=null}={}) {
    const url = new URL(target, location.href);
    if (window.frameElement?.id === 'runnerOrganizerFrame' && parent.MILITOPO_ORGANIZER_HOST) {
      return parent.MILITOPO_TRANSITION.navigate(url.href, {replace, beforeLeave, button, welcome, logout});
    }
    if (url.origin !== location.origin) throw new Error('La transición solo admite pantallas internas.');
    if (active?.leaving || document.querySelector('#m2RaceV2.m2race-is-racing,[data-militopo-runner-active="true"]')) return false;
    if (pendingButton) return false;
    const orientation = button?.id === 'startupOriBtn';
    if (orientation && active && active !== retry) return false;
    if (button && !orientation && !active && !beforeLeave) {
      const stop = button ? lockButton(button) : () => {};
      const handoff = {stop, leaving:true};
      pendingButton = handoff;
      const controller = new AbortController();
      const timer = setTimeout(() => {
        if (pendingButton !== handoff) return;
        stop();
        pendingButton = null;
        globalThis.__MILITOPO_AUTH_NAVIGATING = false;
        forgetHandoff();
      }, CONFIG.timeoutMs);
      handoff.clear = () => clearTimeout(timer);
      try {
        if (pendingButton !== handoff) return false;
        commitNavigation(url, replace, !welcome, welcome);
        return true;
      } catch (error) {
        handoff.clear();
        stop();
        pendingButton = null;
        globalThis.__MILITOPO_AUTH_NAVIGATING = false;
        forgetHandoff();
        throw error;
      }
    }
    const state = active || mount({entering:true, welcome, orientation});
    if (logout) configureLogout(state, false);
    state.leaving = true;
    if (state.splash && state.intro) {
      try {
        await state.intro;
        await Promise.all([state.content, state.scene].map(node => fade(node, 0, 150, state.controller.signal)));
      } catch (_) {}
    }
    const signal = newAttempt(state);
    try {
      if (logout) {
        // La salida real se inicia enseguida. La espera es solo visual.
        const logo = state.root.querySelector('.mp-loading-logo');
        const show = async () => {
          await fade(state.root, 1, 225, signal);
          if (logo?.decode) await Promise.race([logo.decode().catch(()=>{}),delay(500,signal)]);
          await painted(signal);
          await delay(reduced() ? 0 : 800, signal);
        };
        await untilAborted(signal, Promise.all([show(),Promise.resolve().then(beforeLeave)]));
      } else {
        await fade(state.root, 1, state.welcome || orientation ? 220 : 120, signal);
        await coverReady(state, signal);
        await painted(signal);
        if (beforeLeave) await untilAborted(signal, beforeLeave());
      }
      commitNavigation(url, replace, false, welcome, logout, orientation);
      const stalled = () => fail(signal.reason);
      signal.addEventListener('abort', stalled, {once:true});
      return true;
    } catch (error) { fail(error); return false; }

    function fail(error) {
      if (active !== state || state.controller.signal !== signal || !state.leaving || state.suspended) return;
      state.leaving = false;
      globalThis.__MILITOPO_AUTH_NAVIGATING = false;
      try { sessionStorage.removeItem('militopo_v2_allow_navigation_once'); } catch (_) {}
      showError(state, error, () => { void navigate(url.href, {replace, beforeLeave, welcome, logout, button:orientation ? button : undefined, retry:state}); });
    }
  }

  function forgetHandoff() {
    revealDocument();
    try {
      sessionStorage.removeItem('militopo_screen_handoff');
      sessionStorage.removeItem('militopo_v2_allow_navigation_once');
    } catch (_) {}
  }

  function commitNavigation(url, replace, inline, welcome=null, logout=false, orientation=false) {
    if (inline) retainModeFrame();
    try {
      sessionStorage.setItem('militopo_screen_handoff', JSON.stringify({url:url.href, time:Date.now(), inline, welcome, logout, orientation, source:location.pathname}));
      sessionStorage.setItem('militopo_v2_allow_navigation_once', '1');
    } catch (_) {}
    globalThis.__MILITOPO_AUTH_NAVIGATING = true;
    if (replace) location.replace(url.href); else location.assign(url.href);
  }

  function visible(node) { return node && !node.hidden && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden'; }

  async function entryTask(kind, signal) {
    await waitFor(() => document.readyState !== 'loading', signal);
    if (kind === 'runner') {
      const prepare = await waitFor(() => globalThis.MILITOPO_RUNNER_PREPARE, signal);
      const ready = () => globalThis.MILITOPO_RUNNER_ENTRY_READY || globalThis.MILITOPO_RUNNER_OFFLINE_READY;
      if (!ready() && !await prepare()) await waitFor(ready, signal);
      const picker = document.getElementById('militopoOrientationModes');
      return visible(picker) ? picker : document.querySelector('[data-runner-panel].is-active');
    }
    await waitFor(() => globalThis.MILITOPO_ENTRY_AUTH_READY, signal);
    const login = () => document.getElementById('militopoV2AuthOverlay');
    if (kind === 'access') return waitFor(() => visible(login()) && login(), signal);
    if (kind === 'root') {
      return waitFor(() => {
        if (document.body.classList.contains('militopo-booting')) return null;
        if (visible(login())) return login();
        const chooser = document.getElementById('startupModeOverlay');
        const button = document.getElementById('startupOriBtn');
        if (visible(chooser) && button && !button.disabled) return chooser;
        const dashboard = document.getElementById('m2RunnerDashboard');
        if (visible(dashboard)) return dashboard;
        const topography = document.querySelector('body.topografia-visible > .container');
        return visible(topography) ? topography : null;
      }, signal);
    }
    const user = await waitFor(() => {
      if (visible(login())) return login();
      const auth = globalThis.MILITOPO_V2_AUTH;
      return auth?.uid && auth.emailVerified ? auth : null;
    }, signal);
    if (user === login()) return user;
    if (!['organizer','super_admin'].includes(user.role)) {
      await navigate(new URL('orientacion/participante/', base).href, {replace:true});
      return null;
    }
    const modes = await waitFor(() => {
      const gate = globalThis.MILITOPO_ORIENTATION_MODES;
      return gate?.canOrganize() ? gate : null;
    }, signal);
    return modes.prepareEntry(signal);
  }

  async function welcomeLogin(name, target=null, openAccountView=null) {
    if (!loginViewportReady || document.activeElement?.matches("input,textarea")) prepareLogin();
    const settledGeometry = await loginViewportReady;
    if (settledGeometry && settledGeometry !== viewportGeometry(window.visualViewport)) {
      prepareLogin();
      await loginViewportReady;
    }
    loginViewportReady = null;
    const welcome = {name:String(name || '').trim(), start:null};
    if (active || pendingButton) return false;
    if (target) return navigate(target, {replace:true, welcome});
    const state = mount({kind:entryKind, welcome, entering:true});
    void present(state, signal => {
      // Exchange the login form for the account only after the welcome is opaque.
      if (openAccountView) {
        openAccountView();
        openAccountView = null;
      }
      return entryKind === 'local' ? document.body : entryTask(entryKind, signal);
    });
    return state.promise;
  }

  function bootEntry(kind) {
    entryKind = kind;
    if (active) return active.promise;
    const handoff = incoming;
    incoming = null;
    let internal = Boolean(handoff);
    let welcome = null;
    try {
      sessionStorage.removeItem('militopo_screen_handoff');
    } catch (_) {}
    if (handoff && welcomeEntry && (handoff.welcome.start === null || Number.isFinite(handoff.welcome.start))) welcome = handoff.welcome;
    const navType = performance.getEntriesByType('navigation')[0]?.type;
    if (navType !== 'reload' && document.referrer) {
      const source = new URL(document.referrer);
      internal ||= source.origin === base.origin && source.pathname.startsWith(base.pathname);
    }
    const pagePath = path => path?.replace(/(?:\/index\.html|\/)?$/, '/');
    const from = pagePath(handoff?.source);
    const modes = new URL('orientacion/', base).pathname;
    const runner = new URL('orientacion/participante/', base).pathname;
    const modeEntry = handoff?.inline && ((kind === 'runner' && from === modes) || (kind === 'orientation' && from === runner));
    const state = mount({kind, splash:!internal, welcome, orientation:orientationEntry && !!handoff, modeEntry});
    if (kind === 'access' && handoff?.logout) configureLogout(state, true);
    void present(state, signal => entryTask(kind, signal));
    return state.promise;
  }

  function soft(node) {
    if (active || !node || reduced() || !node.animate) return;
    animations.get(node)?.cancel();
    animations.set(node, node.animate([{opacity:.82, transform:'translateY(3px)'},{opacity:1, transform:'translateY(0)'}],
      {duration:175, easing:'cubic-bezier(.2,.65,.3,1)'}));
  }

  globalThis.MILITOPO_TRANSITION = Object.freeze({config:CONFIG, navigate, prepareLogin, finishLogin, welcomeLogin, waitFor, bootEntry, soft, settleView,
    runInline, active:() => Boolean(active || pendingButton), isEntering:kind => active?.kind === kind && active.entryPending});
  addEventListener('pagehide', () => {
    pendingButton?.clear?.();
    if (!active) return;
    active.suspended = true;
    clearTimeout(active.timer);
    active.controller?.abort();
  });
  addEventListener('pageshow', event => {
    if (!event.persisted) return;
    globalThis.__MILITOPO_AUTH_NAVIGATING = false;
    pendingButton?.stop();
    pendingButton = null;
    finishLogin();
    revealDocument();
    if (active) release(active, {ok:false, cancelled:true});
  });
})();
