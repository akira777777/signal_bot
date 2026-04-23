// src/web/templates.js
// Single responsibility: server-rendered HTML via template literals.
// Chosen over nunjucks to avoid a build/template engine dep for a 5-page UI.
// htmx + Alpine.js + Tailwind CDN handle interactivity on the client.
// UI strings are in Russian.

const ESC = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, (c) => ESC[c]);
}

const STATE_LABELS = {
  running: 'работает',
  paused: 'пауза',
  stopped: 'остановлен',
  sending: 'отправка',
};

export function layout({ title, csrfToken, body, active }) {
  const nav = [
    ['/', 'Панель'],
    ['/message', 'Сообщение'],
    ['/recipients', 'Получатели'],
    ['/schedule', 'Расписание'],
  ];
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="csrf-token" content="${esc(csrfToken)}" />
  <title>${esc(title)} — Signal Auto-Poster</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/htmx.org@1.9.12"></script>
  <script src="https://unpkg.com/alpinejs@3.14.1" defer></script>
  <script>
    document.addEventListener('htmx:configRequest', (e) => {
      const m = document.querySelector('meta[name="csrf-token"]');
      if (m) e.detail.headers['x-csrf-token'] = m.content;
    });
  </script>
</head>
<body class="min-h-screen bg-slate-950 text-slate-100 antialiased">
  <header class="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
    <div class="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
      <a href="/" class="font-semibold tracking-tight">Signal Auto-Poster</a>
      <nav class="flex gap-1 text-sm">
        ${nav
          .map(
            ([href, label]) =>
              `<a href="${href}" class="px-3 py-1.5 rounded ${
                active === href
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }">${esc(label)}</a>`,
          )
          .join('')}
        <form method="post" action="/logout" class="ml-2">
          <button class="px-3 py-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800/60 text-sm">Выйти</button>
        </form>
      </nav>
    </div>
  </header>
  <main class="max-w-5xl mx-auto px-6 py-8">
    ${body}
  </main>
</body>
</html>`;
}

export function loginPage({ csrfToken, error }) {
  return `<!doctype html><html lang="ru"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Вход — Signal Auto-Poster</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head><body class="min-h-screen bg-slate-950 text-slate-100 grid place-items-center">
  <form method="post" action="/login" class="w-full max-w-sm p-6 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
    <h1 class="text-lg font-semibold">Вход в Signal Auto-Poster</h1>
    ${error ? `<p class="text-sm text-rose-400">${esc(error)}</p>` : ''}
    <label class="block text-sm">
      <span class="text-slate-400">Токен доступа</span>
      <input type="password" name="token" autofocus required
             class="mt-1 w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-600" />
    </label>
    <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
    <button class="w-full py-2 rounded bg-sky-600 hover:bg-sky-500 font-medium">Войти</button>
    <p class="text-xs text-slate-500">Токен напечатан в stdout при первом запуске или задан через <code>WEB_AUTH_TOKEN</code>.</p>
  </form>
</body></html>`;
}

function statusCard(status) {
  const s = status.schedule;
  const badge =
    s?.state === 'running'
      ? 'bg-emerald-600'
      : s?.state === 'sending'
        ? 'bg-sky-600'
        : s?.state === 'paused'
          ? 'bg-amber-600'
          : 'bg-slate-600';
  const stateLabel = STATE_LABELS[s?.state] ?? 'неизвестно';
  const modeLabel = s?.mode === 'interval' ? 'интервал' : s?.mode === 'cron' ? 'cron' : '—';
  return `<div class="rounded-xl p-5 bg-slate-900/60 border border-slate-800">
    <div class="text-xs uppercase tracking-wide text-slate-400">Состояние</div>
    <div class="mt-2 flex items-center gap-2">
      <span class="inline-block h-2.5 w-2.5 rounded-full ${badge}"></span>
      <span class="text-xl font-semibold">${esc(stateLabel)}</span>
    </div>
    <div class="mt-4 text-xs text-slate-400">
      режим: <span class="text-slate-200">${esc(modeLabel)}</span>
      ${s?.mode === 'interval' ? `· каждые ${esc(s.interval_minutes)} мин` : ''}
      ${s?.mode === 'cron' ? `· <code>${esc(s.cron_expr)}</code>` : ''}
      ${s?.dry_run ? `<span class="ml-2 text-amber-400">СУХОЙ ЗАПУСК</span>` : ''}
    </div>
  </div>`;
}

function countersCard(c) {
  const rate = c.successRate === null ? '—' : `${Math.round(c.successRate * 100)}%`;
  return `<div class="rounded-xl p-5 bg-slate-900/60 border border-slate-800">
    <div class="text-xs uppercase tracking-wide text-slate-400">За 24 часа</div>
    <div class="mt-3 text-3xl font-semibold">${esc(c.total)}</div>
    <div class="text-xs text-slate-400">попыток · успех ${esc(rate)}</div>
  </div>`;
}

function nextRunCard(status) {
  const next = status.nextRunAt
    ? new Date(status.nextRunAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
    : status.schedule?.mode === 'cron'
      ? 'по cron'
      : '—';
  return `<div class="rounded-xl p-5 bg-slate-900/60 border border-slate-800">
    <div class="text-xs uppercase tracking-wide text-slate-400">Следующий запуск</div>
    <div class="mt-3 text-lg font-medium">${esc(next)}</div>
    <div class="text-xs text-slate-400 mt-1">очередь повторов: ${esc(status.retryQueueDepth)}</div>
  </div>`;
}

export function eventsFragment(events) {
  if (!events.length) return `<div class="px-5 py-8 text-sm text-slate-500">Событий пока нет.</div>`;
  return events
    .map(
      (e) => `<div class="px-5 py-2 text-sm flex items-baseline gap-3">
      <span class="text-xs text-slate-500 w-40 shrink-0 font-mono">${esc(new Date(e.ts).toISOString().replace('T', ' ').slice(0, 19))}</span>
      <span class="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${
        e.level === 'error'
          ? 'bg-rose-900/60 text-rose-200'
          : e.level === 'warn'
            ? 'bg-amber-900/60 text-amber-200'
            : 'bg-slate-800 text-slate-300'
      }">${esc(e.level)}</span>
      <span class="text-slate-400 w-20 shrink-0">${esc(e.category)}</span>
      <span>${esc(e.message)}</span>
    </div>`,
    )
    .join('');
}

export function dashboardPage({ status, events, counters, csrfToken }) {
  const body = `
  <section class="grid gap-6 md:grid-cols-3">
    ${statusCard(status)}
    ${countersCard(counters)}
    ${nextRunCard(status)}
  </section>

  <section class="mt-8 rounded-xl border border-slate-800 bg-slate-900/60">
    <header class="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
      <h2 class="font-medium">Последние события</h2>
      <div hx-get="/fragments/events" hx-trigger="every 5s" hx-target="#events-list" hx-swap="innerHTML"
           class="text-xs text-slate-500">обновляется автоматически</div>
    </header>
    <div id="events-list" class="divide-y divide-slate-800">
      ${eventsFragment(events)}
    </div>
  </section>
  `;
  return layout({ title: 'Панель', csrfToken, body, active: '/' });
}

export function recipientsPage({ recipients, csrfToken }) {
  const rows = recipients.length
    ? recipients
        .map(
          (r) => `<tr class="border-t border-slate-800">
        <td class="px-4 py-2"><code class="text-slate-300">${esc(r.identifier)}</code></td>
        <td class="px-4 py-2">${esc(r.label)}</td>
        <td class="px-4 py-2 text-xs text-slate-400">${esc(r.type === 'group' ? 'группа' : 'номер')}</td>
        <td class="px-4 py-2">${r.enabled ? '<span class="text-emerald-400">вкл</span>' : '<span class="text-slate-500">выкл</span>'}</td>
        <td class="px-4 py-2 text-right space-x-2">
          <button hx-patch="/api/recipients/${esc(r.id)}"
                  hx-vals='{"enabled": ${r.enabled ? 'false' : 'true'}}'
                  hx-swap="none"
                  hx-on::after-request="window.location.reload()"
                  class="text-xs text-sky-400 hover:text-sky-300">${r.enabled ? 'выключить' : 'включить'}</button>
          <button hx-delete="/api/recipients/${esc(r.id)}"
                  hx-confirm="Удалить «${esc(r.label)}»?"
                  hx-swap="none"
                  hx-on::after-request="window.location.reload()"
                  class="text-xs text-rose-400 hover:text-rose-300">удалить</button>
        </td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="px-4 py-8 text-center text-slate-500">Получателей пока нет.</td></tr>`;

  const body = `
  <section class="rounded-xl border border-slate-800 bg-slate-900/60">
    <header class="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
      <h2 class="font-medium">Получатели</h2>
      <button hx-post="/api/recipients/sync"
              hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="text-sm px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Синхронизировать с Signal</button>
    </header>
    <table class="w-full text-sm">
      <thead class="text-left text-xs uppercase tracking-wide text-slate-400">
        <tr>
          <th class="px-4 py-2">Идентификатор</th>
          <th class="px-4 py-2">Название</th>
          <th class="px-4 py-2">Тип</th>
          <th class="px-4 py-2">Статус</th>
          <th class="px-4 py-2"></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </section>

  <section class="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
    <h3 class="font-medium">Добавить получателя</h3>
    <form hx-post="/api/recipients" hx-swap="none"
          hx-on::after-request="this.reset(); window.location.reload()"
          class="mt-3 grid gap-3 md:grid-cols-4">
      <select name="type" class="bg-slate-800 border border-slate-700 rounded px-3 py-2">
        <option value="group">группа</option>
        <option value="number">номер</option>
      </select>
      <input name="identifier" required placeholder="group.abc… или +7..."
             class="bg-slate-800 border border-slate-700 rounded px-3 py-2 md:col-span-2" />
      <input name="label" required placeholder="Название"
             class="bg-slate-800 border border-slate-700 rounded px-3 py-2" />
      <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
      <button class="md:col-span-4 py-2 rounded bg-sky-600 hover:bg-sky-500 font-medium">Добавить</button>
    </form>
  </section>
  `;
  return layout({ title: 'Получатели', csrfToken, body, active: '/recipients' });
}

export function messagePage({ message, attachments, csrfToken, recipients }) {
  const attRows = attachments.length
    ? attachments
        .map(
          (a) => `<li class="flex items-center justify-between px-4 py-2 border-t border-slate-800 text-sm">
      <span class="truncate">${esc(a.filename)} <span class="text-slate-500 text-xs">(${Math.round(a.size_bytes / 1024)} КБ)</span></span>
      <button hx-delete="/api/attachments/${esc(a.id)}"
              hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="text-xs text-rose-400 hover:text-rose-300">удалить</button>
    </li>`,
        )
        .join('')
    : `<li class="px-4 py-4 text-sm text-slate-500">Вложений нет.</li>`;

  const recipOptions = recipients
    .map(
      (r) => `<option value="${esc(r.id)}">${esc(r.label)} (${esc(r.identifier)})</option>`,
    )
    .join('');

  const body = `
  <section class="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
    <h2 class="font-medium">Текст сообщения</h2>
    <form hx-put="/api/message" hx-swap="none" class="mt-3 space-y-3">
      <textarea name="text" rows="8"
        class="w-full bg-slate-800 border border-slate-700 rounded p-3 font-mono text-sm"
        placeholder="Введите сообщение, которое увидят получатели в Signal…">${esc(message.text)}</textarea>
      <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
      <div class="flex items-center gap-3">
        <button class="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 font-medium">Сохранить</button>
        <span class="text-xs text-slate-500">Signal отправляет текст «как есть» — Markdown не поддерживается.</span>
      </div>
    </form>
  </section>

  <section class="mt-8 rounded-xl border border-slate-800 bg-slate-900/60">
    <header class="px-5 py-3 border-b border-slate-800"><h3 class="font-medium">Вложения</h3></header>
    <ul class="divide-y divide-slate-800">${attRows}</ul>
    <form hx-post="/api/attachments" hx-encoding="multipart/form-data"
          hx-swap="none" hx-on::after-request="this.reset(); window.location.reload()"
          class="px-5 py-4 border-t border-slate-800 flex items-center gap-3">
      <input type="file" name="file" required class="text-sm" />
      <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
      <button class="text-sm px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700">Загрузить</button>
    </form>
  </section>

  <section class="mt-8 rounded-xl border border-slate-800 bg-slate-900/60 p-5">
    <h3 class="font-medium">Тестовая отправка</h3>
    <form hx-post="/api/schedule/test-send" hx-swap="innerHTML" hx-target="#test-result"
          class="mt-3 grid gap-3 md:grid-cols-3">
      <select name="recipient_id" required class="bg-slate-800 border border-slate-700 rounded px-3 py-2 md:col-span-2">
        <option value="">Выберите получателя…</option>
        ${recipOptions}
      </select>
      <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
      <button class="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 font-medium">Отправить тест</button>
    </form>
    <div id="test-result" class="mt-3 text-sm"></div>
  </section>
  `;
  return layout({ title: 'Сообщение', csrfToken, body, active: '/message' });
}

export function schedulePage({ schedule, status, csrfToken }) {
  const s = schedule;
  const body = `
  <section class="rounded-xl border border-slate-800 bg-slate-900/60 p-5" x-data="{mode:'${esc(s.mode)}'}">
    <h2 class="font-medium">Расписание</h2>
    <form hx-put="/api/schedule" hx-swap="none"
          hx-on::after-request="window.location.reload()"
          class="mt-4 grid gap-3 md:grid-cols-2">
      <label class="text-sm">
        <span class="text-slate-400">Режим</span>
        <select name="mode" x-model="mode" class="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2">
          <option value="interval" ${s.mode === 'interval' ? 'selected' : ''}>Интервал</option>
          <option value="cron" ${s.mode === 'cron' ? 'selected' : ''}>Cron</option>
        </select>
      </label>

      <label class="text-sm" x-show="mode === 'interval'">
        <span class="text-slate-400">Интервал (минут)</span>
        <input type="number" min="1" name="interval_minutes" value="${esc(s.interval_minutes ?? 60)}"
               class="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2" />
      </label>

      <label class="text-sm md:col-span-2" x-show="mode === 'cron'">
        <span class="text-slate-400">Cron-выражение (5 полей)</span>
        <input name="cron_expr" value="${esc(s.cron_expr ?? '')}" placeholder="*/15 * * * *"
               class="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2 font-mono" />
      </label>

      <label class="text-sm">
        <span class="text-slate-400">Часовой пояс</span>
        <input name="timezone" value="${esc(s.timezone)}"
               class="mt-1 w-full bg-slate-800 border border-slate-700 rounded px-3 py-2" />
      </label>

      <label class="text-sm flex items-center gap-2 mt-6">
        <input type="checkbox" name="dry_run" value="1" ${s.dry_run ? 'checked' : ''} />
        <span>Сухой запуск (только журнал, без отправки)</span>
      </label>

      <input type="hidden" name="_csrf" value="${esc(csrfToken)}" />
      <div class="md:col-span-2 flex gap-2">
        <button class="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 font-medium">Сохранить</button>
      </div>
    </form>

    <div class="mt-6 flex flex-wrap gap-2">
      <button hx-post="/api/schedule/start" hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500">Старт</button>
      <button hx-post="/api/schedule/pause" hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="px-4 py-2 rounded bg-amber-600 hover:bg-amber-500">Пауза</button>
      <button hx-post="/api/schedule/resume" hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="px-4 py-2 rounded bg-sky-700 hover:bg-sky-600">Продолжить</button>
      <button hx-post="/api/schedule/stop" hx-swap="none"
              hx-on::after-request="window.location.reload()"
              class="px-4 py-2 rounded bg-rose-700 hover:bg-rose-600">Стоп</button>
    </div>

    <div class="mt-4 text-xs text-slate-500">
      состояние: <span class="text-slate-200">${esc(STATE_LABELS[status.schedule?.state] ?? status.schedule?.state)}</span>
      · следующий: ${esc(status.nextRunAt ? new Date(status.nextRunAt).toISOString() : '—')}
    </div>
  </section>
  `;
  return layout({ title: 'Расписание', csrfToken, body, active: '/schedule' });
}
