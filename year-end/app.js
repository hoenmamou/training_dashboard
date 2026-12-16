import { config } from './config.js';

const $ = id => document.getElementById(id);
const content = $('content');
const outline = $('outline');
const tab = crypto.randomUUID();
const sessionKey = 'hoen-eoy-staff-session';
const base = config.supabaseUrl;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const focused = () => document.visibilityState === 'visible' && document.hasFocus();
const clock = ms => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};
let accessToken = sessionStorage.getItem(sessionKey);
let state;
let player;
let lastPlaybackPosition;
let pending = Promise.resolve();
let failed = false;
let transitioning = false;

function status(message) {
  const box = $('status');
  if (box) box.textContent = message;
}

function action(name, answers) {
  const task = pending.then(async () => {
    const response = await fetch(base + '/functions/v1/end-of-year-dsw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: config.publishableKey, Authorization: 'Bearer ' + accessToken },
      body: JSON.stringify({ tab, action: name, answers }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {
      accessToken = null;
      sessionStorage.removeItem(sessionKey);
    }
    if (!response.ok) throw new Error(data.error || 'The training server did not accept this request.');
    return data;
  });
  pending = task.catch(() => {});
  return task;
}

function showError(error) {
  failed = true;
  player?.pause();
  if (!accessToken) {
    state = null;
    showLogin(error.message);
    return;
  }
  status(error.message || 'Training connection interrupted.');
  $('reopen')?.removeAttribute('hidden');
}

function showLogin(message = '') {
  outline.hidden = true;
  content.innerHTML = `<div class="eyebrow">Louisiana HCBS continuing education</div>
    <h1>2026 End-of-Year DSW Training</h1>
    <p>Work through nine narrated modules, complete the practice activities and pass the final assessment.</p>
    <p>Allow about 50 minutes for a first-attempt completion. Breaks and retakes can add time.</p>
    <form id="login">
      <label for="email">Staff email</label><input id="email" type="email" autocomplete="username" required>
      <label for="password">Password</label><input id="password" type="password" autocomplete="current-password" required>
      <button type="submit" ${config.publishableKey ? '' : 'disabled'}>Sign in</button>
    </form>
    <p class="status" id="status" role="status">${esc(message || (config.publishableKey ? '' : 'Staff sign-in is pending course setup.'))}</p>`;
  $('login').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch(base + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: config.publishableKey },
        body: JSON.stringify({ email: $('email').value.trim(), password: $('password').value }),
      });
      if (!response.ok) throw new Error('Sign-in failed. Check your staff email and password or contact the office.');
      const data = await response.json();
      accessToken = data.access_token;
      sessionStorage.setItem(sessionKey, accessToken);
      await open();
    } catch (error) {
      status(error.message);
      button.disabled = false;
    }
  });
}

async function open() {
  failed = false;
  try {
    render(await action('open'));
  } catch (error) {
    if (!state) showLogin(error.message);
    else showError(error);
  }
}

function renderOutline() {
  outline.hidden = false;
  outline.innerHTML = `<h2>Course modules</h2><ol>${[...state.modules, 'Final assessment'].map((name, index) => {
    const ordinal = index + 1;
    const complete = ordinal < state.ordinal || state.phase === 'complete';
    return `<li ${ordinal === state.ordinal && !complete ? 'aria-current="step"' : ''}>${esc(name)}<small>${complete ? 'Complete' : ordinal === state.ordinal ? 'Current' : 'Locked'}</small></li>`;
  }).join('')}</ol>`;
}

function assessment() {
  return `<form id="assessment">${state.quiz.map((item, index) => `<fieldset><legend>${index + 1}. ${esc(item.prompt)}</legend>
    ${item.options.map((option, value) => `<label><input type="radio" name="question-${index}" value="${value}" required> <span>${esc(option)}</span></label>`).join('')}
    </fieldset>`).join('')}<button id="next" type="submit" ${state.phase === 'final' && state.final_ms < 180000 ? 'disabled' : ''}>Submit answers</button></form>`;
}

function timer(label, value) {
  return `<p class="progress">${label} <strong id="remaining">${clock(value)}</strong></p>`;
}

function certificate() {
  const cert = state.certificate;
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/Chicago' }).format(new Date(cert.completed_at));
  const minutes = Math.floor(cert.eoy_verified_active_seconds / 60);
  return `<article id="certificate"><p>Heaven-On-Earth Network of Mamou, LLC</p>
    <h1>Certificate of Completion</h1><p class="cert-name">${esc(cert.employee_name)}</p>
    <p>Completed the <strong>2026 End-of-Year DSW Training</strong></p>
    <p><strong>${minutes} minutes of verified active training</strong></p>
    <p>${esc(date)} · Final score ${cert.score}%</p>
    <p>Certificate ${esc(cert.certificate_number)}</p>
    <p>1321 Fourth St., Mamou, LA 70554 · 337-468-2730 · office@hoenmamou.com</p></article>
    <div class="actions"><button id="print">Print or save certificate as PDF</button></div>`;
}

function render(updated) {
  if (player) {
    const previous = player;
    player = undefined;
    previous.pause();
  }
  state = updated;
  renderOutline();
  const lesson = state.lesson;
  const final = state.phase === 'final';
  let body;
  if (state.phase === 'complete') body = certificate();
  else if (state.phase === 'audio') {
    body = `<p>${lesson.review_required ? 'Review the full lesson before retrying the knowledge check.' : 'Listen to the full lesson to unlock the practice activity.'}</p>
      <div class="actions"><button id="play" type="button">Play narration</button>
      <button id="next" type="button" disabled>Next lesson step</button></div>
      <div class="progress"><progress id="audio-progress" max="${lesson.audio_ms}" value="${lesson.played_ms}" aria-label="Verified narration progress"></progress></div>
      <div class="transcript">${lesson.paragraphs.map((paragraph, i) => `<p id="paragraph-${i}">${esc(paragraph)}</p>`).join('')}</div>`;
  } else if (state.phase === 'practice') {
    body = `<h2>Practice and review</h2><p>${esc(lesson.exercise)}</p>
      <details><summary>Review lesson text</summary>${lesson.paragraphs.map(paragraph => `<p>${esc(paragraph)}</p>`).join('')}</details>
      <h3>References</h3><ul>${lesson.references.map(url => `<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(url).hostname)} resource</a></li>`).join('')}</ul>
      ${timer('Active review time remaining', 300000 - lesson.active_ms)}
      <button id="next" ${lesson.active_ms < 300000 ? 'disabled' : ''}>Practice complete · Open knowledge check</button>`;
  } else {
    body = `<p>Answer every question. You need 80% to pass.</p>
      ${final ? `<details ${state.last_final_score != null && state.last_final_score < 80 ? 'open' : ''}><summary>Review course summary</summary>
        ${state.review.map(item => `<h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p>`).join('')}</details>
        ${timer('Final review and assessment time remaining', 180000 - state.final_ms)}` : ''}${assessment()}`;
  }
  const notice = state.message ?? (state.score == null ? '' : 'Score ' + state.score + '%.');
  content.innerHTML = `${state.phase === 'complete' ? '' : `<p class="eyebrow">${final ? 'Course assessment' : 'Module ' + state.ordinal + ' of 9'}</p>
    <h1>${esc(final ? 'Final assessment' : lesson.title)}</h1>`}${body}
    <p id="status" class="status" role="status">${esc(notice)}</p>
    <div class="actions"><button id="reopen" class="secondary" hidden>Reopen training session</button><button id="logout" class="secondary">Sign out</button></div>`;
  $('reopen').onclick = open;
  $('logout').onclick = async () => {
    await pause();
    accessToken = null;
    state = null;
    sessionStorage.removeItem(sessionKey);
    showLogin();
  };
  if (state.phase === 'audio') {
    if (lesson.audio_mode === 'browser-google') setupBrowserNarration(lesson);
    else setupAudio(lesson);
  }
  if (state.phase === 'practice') $('next').onclick = () => transition('ready');
  $('assessment')?.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    transition('submit', state.quiz.map((_, index) => Number(data.get('question-' + index))));
  });
  if ($('print')) $('print').onclick = () => window.print();
  content.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function setupAudio(lesson) {
  const audio = new Audio(lesson.audio_url);
  player = audio;
  audio.preload = 'auto';
  audio.playbackRate = 1;
  let seekingTo;
  let lastObserved = 0;
  lastPlaybackPosition = 0;
  audio.addEventListener('loadedmetadata', () => {
    if (player !== audio || !lesson.played_ms) return;
    seekingTo = Math.min(lesson.played_ms / 1000, Math.max(0, audio.duration - 0.5));
    audio.currentTime = seekingTo;
    lastObserved = seekingTo;
    lastPlaybackPosition = seekingTo;
  });
  audio.addEventListener('seeking', () => {
    if (player !== audio || Math.abs(audio.currentTime - (seekingTo ?? lastObserved)) < 0.2) return;
    seekingTo = lastObserved;
    audio.currentTime = lastObserved;
  });
  audio.addEventListener('seeked', () => { seekingTo = undefined; });
  audio.addEventListener('ratechange', () => {
    if (audio.playbackRate !== 1) audio.playbackRate = 1;
  });
  audio.addEventListener('timeupdate', () => {
    if (player !== audio || audio.seeking) return;
    lastObserved = audio.currentTime;
    const now = audio.currentTime * 1000;
    lesson.cue_ms.forEach((cue, i) => {
      const paragraph = $('paragraph-' + i);
      if (now >= cue && (i === lesson.cue_ms.length - 1 || now < lesson.cue_ms[i + 1])) paragraph.setAttribute('aria-current', 'true');
      else paragraph.removeAttribute('aria-current');
    });
  });
  audio.addEventListener('playing', () => {
    if (player !== audio || failed || !focused()) return audio.pause();
    $('play').textContent = 'Pause narration';
    action('tick').catch(showError);
  });
  audio.addEventListener('pause', () => {
    if (player !== audio || audio.ended) return;
    $('play').textContent = 'Resume narration';
    pause();
  });
  audio.addEventListener('waiting', () => { if (player === audio) pause(); });
  audio.addEventListener('ended', () => {
    if (player === audio) transition('audio_end');
  });
  audio.addEventListener('error', () => {
    if (player === audio) showError(new Error('Could not load the Google narration. Reopen the session to retry.'));
  });
  const play = async () => {
    if (failed || !focused()) return;
    try { await audio.play(); }
    catch (error) {
      if (player === audio && error.name !== 'AbortError') status('Select Play narration to start listening.');
    }
  };
  $('play').onclick = () => audio.paused ? play() : audio.pause();
  play();
}

function setupBrowserNarration(lesson) {
  const synth = window.speechSynthesis;
  const segments = [lesson.title, ...lesson.paragraphs];
  let segment = 0;
  let started = 0;
  let total = 0;
  let utterance;
  const transport = {
    paused: true, ended: false, readyState: 4, seeking: false,
    get currentTime() { return (total + (started ? performance.now() - started : 0)) / 1000; },
    pause() {
      if (transport.paused || transport.ended) return;
      total = transport.currentTime * 1000;
      started = 0;
      transport.paused = true;
      utterance = undefined;
      synth.cancel();
      if (player !== transport) return;
      $('play').textContent = 'Resume narration';
      status('Narration paused. The current paragraph will replay when you resume.');
      pause();
    }
  };
  player = transport;
  lastPlaybackPosition = 0;

  function speak() {
    if (transport.paused || player !== transport) return;
    const available = synth.getVoices().filter(voice => /^en-US$/i.test(voice.lang));
    const voice = available.find(voice => /^Google US English$/i.test(voice.name))
      ?? available.find(voice => /Google.*female/i.test(voice.name))
      ?? available.find(voice => /\b(Aria|Jenny|Samantha|Ava|Emma|Zira|Susan|female)\b/i.test(voice.name) && !/\bmale\b/i.test(voice.name));
    if (!voice) {
      transport.paused = true;
      $('play').textContent = 'Play narration';
      status('No supported female U.S. English voice is available. Open the course in Chrome or Edge with a supported voice and try again.');
      return;
    }
    const line = new SpeechSynthesisUtterance(segments[segment].replace(/LaSRS/g, 'Lasers').replace(/\bLDH\b/g, 'Louisiana Department of Health'));
    utterance = line;
    line.voice = voice;
    line.lang = voice.lang;
    line.rate = 0.94;
    line.onstart = () => {
      if (utterance !== line || player !== transport) return;
      if (!focused()) return transport.pause();
      started = performance.now();
      lesson.paragraphs.forEach((_, index) => {
        const element = $('paragraph-' + index);
        if (index + 1 === segment) element.setAttribute('aria-current', 'true');
        else element.removeAttribute('aria-current');
      });
      $('play').textContent = 'Pause narration';
      status('');
      action('tick').catch(showError);
    };
    line.onend = () => {
      if (utterance !== line || player !== transport || transport.paused) return;
      total = transport.currentTime * 1000;
      started = 0;
      segment += 1;
      if (segment < segments.length) return speak();
      transport.ended = true;
      transition('audio_end');
    };
    line.onerror = () => {
      if (utterance !== line || player !== transport) return;
      transport.pause();
      status('Narration was interrupted. Select Resume narration to try again.');
    };
    synth.speak(line);
  }

  $('play').onclick = () => {
    if (!synth || !('SpeechSynthesisUtterance' in window)) {
      status('This browser does not support narration. Open the course in Chrome or Edge.');
      return;
    }
    if (!transport.paused) return transport.pause();
    transport.paused = false;
    speak();
  };
  synth?.getVoices();
}

async function transition(name, answers) {
  if (failed || transitioning || !focused()) return;
  transitioning = true;
  const button = $('next');
  if (button) button.disabled = true;
  try {
    const updated = await action(name, answers);
    if (name === 'audio_end' && updated.phase === 'practice') {
      player = undefined;
      state = updated;
      button.disabled = false;
      button.textContent = 'Continue to practice';
      $('play').disabled = true;
      $('audio-progress').value = $('audio-progress').max;
      status('Narration complete.');
      button.onclick = () => render(state);
    } else {
      render(updated);
    }
  } catch (error) { showError(error); }
  finally { transitioning = false; }
}

function refreshTimer(data) {
  if (data.phase !== state?.phase || data.ordinal !== state.ordinal) return;
  if (data.phase === 'audio') $('audio-progress').value = data.lesson.played_ms;
  if (!['practice', 'final'].includes(data.phase)) return;
  const left = data.phase === 'practice' ? 300000 - data.lesson.active_ms : 180000 - data.final_ms;
  $('remaining').textContent = clock(left);
  $('next').disabled = left > 0;
}

let pulsing = false;
async function pulse() {
  if (pulsing || transitioning || ($('play')?.disabled && state?.phase === 'practice') || failed || !state || !accessToken || !focused() || state.phase === 'complete') return;
  if (state.phase === 'audio') {
    if (!player || player.paused || player.ended || player.seeking || player.readyState < 3) return;
    const position = player.currentTime;
    if (position <= lastPlaybackPosition) return;
    lastPlaybackPosition = position;
  }
  pulsing = true;
  try { refreshTimer(await action('tick')); }
  catch (error) { showError(error); }
  finally { pulsing = false; }
}

async function pause() {
  if (!accessToken || !state || failed || state.phase === 'complete') return;
  try { await action('pause'); }
  catch (error) { showError(error); }
}

function loseFocus() {
  if (player && !player.paused) player.pause();
  else pause();
}
window.addEventListener('blur', loseFocus);
window.addEventListener('focus', pulse);
document.addEventListener('visibilitychange', () => focused() ? pulse() : loseFocus());
window.setInterval(pulse, 2500);

if (accessToken && config.publishableKey) open();
else showLogin();
