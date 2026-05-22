# 🤖 SupportFlow — Умный бот поддержки

**SupportFlow** — Telegram-бот и Mini App для автоматизации службы поддержки.
Снижает нагрузку на команду, ускоряет ответ клиенту и даёт руководителю полную аналитику по обращениям.

---

## 🎯 Что умеет бот

| Функция | Описание |
|---|---|
| 🔍 **FAQ / База знаний** | Полнотекстовый поиск по вопросам и ответам |
| 📦 **Статус заказа** | Мгновенная проверка по номеру |
| 🎫 **Создать тикет** | Категория + приоритет + файл |
| 📋 **Мои тикеты** | История обращений с трекингом статуса |
| 👤 **Оператор** | Маршрутизация сложных кейсов в живую поддержку |
| 📊 **Отчёты** | API с аналитикой по темам обращений |

---

## 🗂 Структура проекта

```
supportflow/
├── bot/               # Telegram-бот (Node.js + Telegraf)
│   ├── bot.js
│   ├── package.json
│   └── Dockerfile
├── backend/           # REST API (Python + FastAPI)
│   ├── main.py
│   ├── requirements.txt
│   └── Dockerfile
├── miniapp/           # Telegram Mini App (HTML/CSS/JS)
│   └── index.html
├── docker-compose.yml
└── .env.example
```

---

## 🚀 Быстрый старт

### 1. Настройка переменных окружения

```bash
cp .env.example .env
# Откройте .env и заполните BOT_TOKEN и другие значения
```

### 2. Запуск через Docker Compose

```bash
docker-compose up -d
```

Сервисы поднимутся автоматически:
- **PostgreSQL** — база данных
- **Backend** — API на http://localhost:3000
- **Bot** — Telegram-бот
- **Mini App** — веб-интерфейс на http://localhost:8080

### 3. Запуск без Docker (разработка)

**Backend:**
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 3000
```

**Bot:**
```bash
cd bot
npm install
BOT_TOKEN=xxx API_URL=http://localhost:3000 node bot.js
```

---

## 🔌 API Endpoints

### Пользователи
| Method | Path | Описание |
|---|---|---|
| `POST` | `/users` | Создать / обновить пользователя |

### FAQ
| Method | Path | Описание |
|---|---|---|
| `GET` | `/faq` | Список всех FAQ |
| `GET` | `/faq/search?q=текст` | Поиск по базе знаний |

### Тикеты
| Method | Path | Описание |
|---|---|---|
| `POST` | `/tickets` | Создать тикет |
| `GET` | `/tickets?telegram_id=X` | Список тикетов пользователя |
| `GET` | `/tickets/{id}` | Тикет по ID |
| `PATCH` | `/tickets/{id}` | Обновить статус тикета |

### Заказы
| Method | Path | Описание |
|---|---|---|
| `GET` | `/orders/{order_id}` | Статус заказа |

### Аналитика
| Method | Path | Описание |
|---|---|---|
| `GET` | `/reports/topics` | Тикеты по категориям |
| `GET` | `/reports/summary` | Сводная статистика |

---

## 📊 Пример отчёта `/reports/summary`

```json
{
  "total_tickets": 248,
  "open": 12,
  "resolved": 221,
  "faq_views": 1840,
  "resolution_rate": 89.1
}
```

---

## 🔧 Команды бота

| Команда / кнопка | Действие |
|---|---|
| `/start` | Приветствие и главное меню |
| 🔍 FAQ / База знаний | Поиск по FAQ |
| 📦 Статус заказа | Проверка заказа по номеру |
| 🎫 Создать тикет | Пошаговое создание тикета |
| 📋 Мои тикеты | Список обращений |
| 👤 Связаться с оператором | Эскалация |

---

## 🛠 Технический стек

- **Bot**: Node.js, Telegraf 4.x
- **Backend**: Python 3.12, FastAPI, asyncpg
- **Database**: PostgreSQL 16
- **Mini App**: Vanilla HTML/CSS/JS (Telegram Web App SDK)
- **Deploy**: Docker Compose
- **Integrations**: Webhooks, Zendesk/Freshdesk (опционально)

---

## 🔗 Подключение Mini App к боту

1. Задеплойте `miniapp/index.html` на HTTPS хост
2. Через @BotFather → Bot Settings → Menu Button → задайте URL
3. Или используйте `Markup.button.webApp('Открыть приложение', MINI_APP_URL)`

---

## 📈 Почему это продаётся

- **Собственник**: экономия 1–3 ставки саппорта = 60–180k₽/мес
- **Руководитель**: -70% рутинных вопросов, SLA ↑, NPS ↑
- **Клиент**: ответ мгновенно, трекинг тикета, без ожидания

---

## 📬 Контакты и кастомизация

Адаптируем под ваш бизнес: брендинг, интеграция с CRM/Helpdesk, AI-поиск по документам.
