const { Telegraf, Markup, session } = require('telegraf');
const { message } = require('telegraf/filters');
const axios = require('axios');
const FormData = require('form-data');

const API_URL = process.env.API_URL || 'http://localhost:3000';
const BOT_TOKEN = process.env.BOT_TOKEN || 'YOUR_BOT_TOKEN';

const bot = new Telegraf(BOT_TOKEN);

// ─── Session middleware ───────────────────────────────────────────────────────
bot.use(session({ defaultSession: () => ({ step: null, ticket: {} }) }));

// ─── Helpers ──────────────────────────────────────────────────────────────────
const MINI_APP_URL = process.env.MINI_APP_URL || 'https://your-domain.com/miniapp';

function mainMenu() {
  return Markup.keyboard([
    ['🔍 FAQ / База знаний', '📦 Статус заказа'],
    ['🎫 Создать тикет',    '📋 Мои тикеты'],
    ['👤 Связаться с оператором'],
  ]).resize();
}

function priorityKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔴 Высокий', 'priority_high')],
    [Markup.button.callback('🟡 Средний', 'priority_medium')],
    [Markup.button.callback('🟢 Низкий',  'priority_low')],
  ]);
}

function categoryKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🚚 Доставка',   'cat_delivery'),
     Markup.button.callback('↩️ Возврат',    'cat_return')],
    [Markup.button.callback('💳 Оплата',     'cat_payment'),
     Markup.button.callback('🔐 Доступ',     'cat_access')],
    [Markup.button.callback('📄 Документы',  'cat_docs'),
     Markup.button.callback('❓ Другое',     'cat_other')],
  ]);
}

function statusEmoji(status) {
  const map = { open: '🟡', in_progress: '🔵', resolved: '✅', closed: '⚫' };
  return map[status] || '⚪';
}

// ─── /start ───────────────────────────────────────────────────────────────────
bot.start(async ctx => {
  const name = ctx.from.first_name || 'друг';
  await ctx.reply(
    `👋 Привет, *${name}*!\n\nЯ — *SupportFlow*, умный помощник службы поддержки.\n\nЧем могу помочь?`,
    { parse_mode: 'Markdown', ...mainMenu() }
  );

  // Register user in backend
  try {
    await axios.post(`${API_URL}/users`, {
      telegram_id: ctx.from.id,
      username: ctx.from.username,
      first_name: ctx.from.first_name,
      last_name: ctx.from.last_name,
    });
  } catch (_) {}
});

// ─── FAQ / База знаний ────────────────────────────────────────────────────────
bot.hears('🔍 FAQ / База знаний', async ctx => {
  ctx.session.step = 'faq_search';
  await ctx.reply(
    '🔍 *База знаний*\n\nВведите ключевое слово или опишите проблему — найду ответ:',
    { parse_mode: 'Markdown', ...Markup.keyboard([['⬅️ Главное меню']]).resize() }
  );
});

// ─── Статус заказа ────────────────────────────────────────────────────────────
bot.hears('📦 Статус заказа', async ctx => {
  ctx.session.step = 'order_status';
  await ctx.reply(
    '📦 Введите *номер заказа* или *номер заявки*:',
    { parse_mode: 'Markdown', ...Markup.keyboard([['⬅️ Главное меню']]).resize() }
  );
});

// ─── Создать тикет ────────────────────────────────────────────────────────────
bot.hears('🎫 Создать тикет', async ctx => {
  ctx.session.step = 'ticket_category';
  ctx.session.ticket = {};
  await ctx.reply(
    '🎫 *Новый тикет*\n\nВыберите категорию обращения:',
    { parse_mode: 'Markdown', ...categoryKeyboard() }
  );
});

// ─── Мои тикеты ──────────────────────────────────────────────────────────────
bot.hears('📋 Мои тикеты', async ctx => {
  try {
    const { data } = await axios.get(`${API_URL}/tickets`, {
      params: { telegram_id: ctx.from.id },
    });

    if (!data.length) {
      return ctx.reply('У вас пока нет обращений. Создайте первый тикет! 🎫', mainMenu());
    }

    for (const t of data.slice(0, 5)) {
      await ctx.reply(
        `${statusEmoji(t.status)} *Тикет #${t.id}*\n` +
        `📂 ${t.category} | 🕐 ${new Date(t.created_at).toLocaleDateString('ru')}\n` +
        `📝 ${t.description.slice(0, 80)}...`,
        {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [Markup.button.callback('🔍 Подробнее', `ticket_${t.id}`)],
          ]),
        }
      );
    }
  } catch (e) {
    await ctx.reply('⚠️ Не удалось загрузить тикеты. Попробуйте позже.', mainMenu());
  }
});

// ─── Оператор ─────────────────────────────────────────────────────────────────
bot.hears('👤 Связаться с оператором', async ctx => {
  try {
    await axios.post(`${API_URL}/escalate`, { telegram_id: ctx.from.id });
  } catch (_) {}

  await ctx.reply(
    '👤 *Запрос передан оператору*\n\nОператор ответит вам в течение нескольких минут.\n\nВремя работы: *Пн–Пт 9:00–18:00*',
    { parse_mode: 'Markdown', ...mainMenu() }
  );
});

// ─── Главное меню ─────────────────────────────────────────────────────────────
bot.hears('⬅️ Главное меню', async ctx => {
  ctx.session.step = null;
  ctx.session.ticket = {};
  await ctx.reply('🏠 Главное меню', mainMenu());
});

// ─── Inline callbacks ─────────────────────────────────────────────────────────
bot.action(/^cat_(.+)$/, async ctx => {
  const catMap = {
    delivery: '🚚 Доставка', return: '↩️ Возврат',
    payment: '💳 Оплата', access: '🔐 Доступ',
    docs: '📄 Документы', other: '❓ Другое',
  };
  ctx.session.ticket.category = catMap[ctx.match[1]] || 'Другое';
  ctx.session.step = 'ticket_description';
  await ctx.answerCbQuery();
  await ctx.reply(
    `✅ Категория: *${ctx.session.ticket.category}*\n\n📝 Опишите вашу проблему подробнее:`,
    { parse_mode: 'Markdown' }
  );
});

bot.action(/^priority_(.+)$/, async ctx => {
  const map = { high: 'Высокий 🔴', medium: 'Средний 🟡', low: 'Низкий 🟢' };
  ctx.session.ticket.priority = map[ctx.match[1]] || 'Средний';
  ctx.session.step = 'ticket_file';
  await ctx.answerCbQuery();
  await ctx.reply(
    `✅ Приоритет: *${ctx.session.ticket.priority}*\n\n📎 Прикрепите файл или скриншот (необязательно), или нажмите *«Пропустить»*:`,
    {
      parse_mode: 'Markdown',
      ...Markup.keyboard([['⏭ Пропустить', '⬅️ Главное меню']]).resize(),
    }
  );
});

bot.action(/^ticket_(\d+)$/, async ctx => {
  await ctx.answerCbQuery();
  try {
    const { data: t } = await axios.get(`${API_URL}/tickets/${ctx.match[1]}`);
    await ctx.reply(
      `${statusEmoji(t.status)} *Тикет #${t.id}*\n\n` +
      `📂 Категория: ${t.category}\n` +
      `⚡ Приоритет: ${t.priority}\n` +
      `📅 Создан: ${new Date(t.created_at).toLocaleString('ru')}\n` +
      `🔄 Статус: ${t.status}\n\n` +
      `📝 *Описание:*\n${t.description}`,
      { parse_mode: 'Markdown' }
    );
  } catch (_) {
    await ctx.reply('⚠️ Тикет не найден.');
  }
});

// ─── Text handler (step machine) ──────────────────────────────────────────────
bot.on(message('text'), async ctx => {
  const text = ctx.message.text;
  const step = ctx.session.step;

  // FAQ Search
  if (step === 'faq_search') {
    try {
      const { data } = await axios.get(`${API_URL}/faq/search`, { params: { q: text } });

      if (!data.length) {
        return ctx.reply(
          '😔 По вашему запросу ничего не найдено.\n\nПопробуйте другие слова или создайте тикет.',
          Markup.inlineKeyboard([
            [Markup.button.callback('🎫 Создать тикет', 'create_ticket')],
          ])
        );
      }

      for (const item of data.slice(0, 3)) {
        await ctx.reply(
          `❓ *${item.question}*\n\n💬 ${item.answer}`,
          { parse_mode: 'Markdown' }
        );
      }

      if (data.length > 3) {
        await ctx.reply(`Показано 3 из ${data.length} результатов. Уточните запрос для лучшего результата.`);
      }
    } catch (e) {
      await ctx.reply('⚠️ Ошибка поиска. Попробуйте позже.');
    }
    return;
  }

  // Order status
  if (step === 'order_status') {
    try {
      const { data } = await axios.get(`${API_URL}/orders/${encodeURIComponent(text)}`);
      await ctx.reply(
        `📦 *Заказ #${data.order_id}*\n\n` +
        `🔄 Статус: *${data.status}*\n` +
        `📅 Обновлено: ${new Date(data.updated_at).toLocaleString('ru')}\n` +
        `📍 ${data.info || ''}`,
        { parse_mode: 'Markdown', ...mainMenu() }
      );
    } catch (_) {
      await ctx.reply('❌ Заказ не найден. Проверьте номер и попробуйте ещё раз.', mainMenu());
    }
    ctx.session.step = null;
    return;
  }

  // Ticket description
  if (step === 'ticket_description') {
    ctx.session.ticket.description = text;
    ctx.session.step = 'ticket_priority';
    await ctx.reply(
      '⚡ Укажите приоритет обращения:',
      { ...priorityKeyboard() }
    );
    return;
  }

  // Skip file
  if (step === 'ticket_file' && text === '⏭ Пропустить') {
    await submitTicket(ctx);
    return;
  }
});

// ─── File/photo handler ───────────────────────────────────────────────────────
bot.on([message('document'), message('photo')], async ctx => {
  if (ctx.session.step !== 'ticket_file') return;

  let fileId;
  if (ctx.message.document) {
    fileId = ctx.message.document.file_id;
    ctx.session.ticket.file_name = ctx.message.document.file_name;
  } else if (ctx.message.photo) {
    fileId = ctx.message.photo[ctx.message.photo.length - 1].file_id;
    ctx.session.ticket.file_name = 'screenshot.jpg';
  }

  if (fileId) {
    const link = await ctx.telegram.getFileLink(fileId);
    ctx.session.ticket.file_url = link.href;
  }

  await submitTicket(ctx);
});

// ─── Submit ticket ────────────────────────────────────────────────────────────
async function submitTicket(ctx) {
  try {
    const { data } = await axios.post(`${API_URL}/tickets`, {
      telegram_id: ctx.from.id,
      username: ctx.from.username,
      ...ctx.session.ticket,
    });

    await ctx.reply(
      `✅ *Тикет #${data.id} создан!*\n\n` +
      `📂 Категория: ${data.category}\n` +
      `⚡ Приоритет: ${data.priority}\n\n` +
      `Мы ответим вам как можно скорее. Вы можете отслеживать статус в разделе *«Мои тикеты»*.`,
      { parse_mode: 'Markdown', ...mainMenu() }
    );
  } catch (e) {
    await ctx.reply('⚠️ Ошибка при создании тикета. Попробуйте позже.', mainMenu());
  }

  ctx.session.step = null;
  ctx.session.ticket = {};
}

// ─── Launch ───────────────────────────────────────────────────────────────────
bot.launch(() => console.log('🤖 SupportFlow bot started'));
process.once('SIGINT',  () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
