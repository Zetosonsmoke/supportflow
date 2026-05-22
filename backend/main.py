from fastapi import FastAPI, HTTPException, UploadFile, File, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime
import asyncpg
import os
import httpx
import json

app = FastAPI(title="SupportFlow API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:password@localhost/supportflow")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
BOT_TOKEN = os.getenv("BOT_TOKEN", "")

# ─── DB Pool ──────────────────────────────────────────────────────────────────
pool: asyncpg.Pool = None

@app.on_event("startup")
async def startup():
    global pool
    pool = await asyncpg.create_pool(DATABASE_URL)
    await init_db()

@app.on_event("shutdown")
async def shutdown():
    await pool.close()

async def init_db():
    async with pool.acquire() as conn:
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                telegram_id BIGINT UNIQUE NOT NULL,
                username TEXT,
                first_name TEXT,
                last_name TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS faq (
                id SERIAL PRIMARY KEY,
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                category TEXT,
                keywords TEXT[],
                views INT DEFAULT 0,
                created_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS tickets (
                id SERIAL PRIMARY KEY,
                telegram_id BIGINT NOT NULL,
                username TEXT,
                category TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'Средний',
                description TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                file_url TEXT,
                file_name TEXT,
                operator_id BIGINT,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            CREATE TABLE IF NOT EXISTS orders (
                id SERIAL PRIMARY KEY,
                order_id TEXT UNIQUE NOT NULL,
                telegram_id BIGINT,
                status TEXT NOT NULL,
                info TEXT,
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );
        """)
        # Seed FAQ if empty
        count = await conn.fetchval("SELECT COUNT(*) FROM faq")
        if count == 0:
            await seed_faq(conn)

async def seed_faq(conn):
    items = [
        ("Как отследить мой заказ?", "Введите номер заказа в разделе «Статус заказа». Также трек-номер отправляется на вашу почту после отправки.", "Доставка", ["заказ","трек","отследить","доставка"]),
        ("Как оформить возврат?", "Обратитесь к нам в течение 14 дней после получения. Оформите тикет в категории «Возврат», приложите фото товара и мы свяжемся с вами.", "Возврат", ["возврат","вернуть","обмен"]),
        ("Какие способы оплаты доступны?", "Принимаем карты Visa/Mastercard, СБП, криптовалюту и наличные при самовывозе.", "Оплата", ["оплата","платёж","карта","sbp"]),
        ("Как восстановить доступ к аккаунту?", "Нажмите «Забыл пароль» на странице входа. Если не помогает — создайте тикет в категории «Доступ».", "Доступ", ["пароль","вход","доступ","аккаунт"]),
        ("Как получить закрывающие документы?", "Документы (акты, счета) автоматически формируются после оплаты и отправляются на email. Повторный запрос — через тикет «Документы».", "Документы", ["документы","акт","счёт","договор"]),
        ("Сколько идёт доставка?", "По Москве — 1-2 дня, по России — 3-7 дней, международная — 10-21 день.", "Доставка", ["сколько","доставка","срок","дней"]),
        ("Как изменить адрес доставки?", "Адрес можно изменить до момента отправки заказа. Создайте тикет с номером заказа и новым адресом.", "Доставка", ["адрес","изменить","доставка"]),
        ("Что делать если товар пришёл повреждённым?", "Сфотографируйте повреждение и создайте тикет в категории «Возврат» с высоким приоритетом. Мы решим вопрос в течение 24 часов.", "Возврат", ["поврежден","брак","сломан","плохое качество"]),
    ]
    await conn.executemany(
        "INSERT INTO faq (question, answer, category, keywords) VALUES ($1, $2, $3, $4)",
        items
    )
    # Seed demo orders
    demo_orders = [
        ("ORD-2024-001", None, "В пути 🚚", "Передан в службу доставки СДЭК"),
        ("ORD-2024-002", None, "Доставлен ✅", "Получен 02.04.2024"),
        ("ORD-2024-003", None, "Обрабатывается ⏳", "Склад формирует посылку"),
    ]
    await conn.executemany(
        "INSERT INTO orders (order_id, telegram_id, status, info) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        demo_orders
    )

# ─── Models ───────────────────────────────────────────────────────────────────
class UserCreate(BaseModel):
    telegram_id: int
    username: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None

class TicketCreate(BaseModel):
    telegram_id: int
    username: Optional[str] = None
    category: str
    priority: str = "Средний 🟡"
    description: str
    file_url: Optional[str] = None
    file_name: Optional[str] = None

class TicketUpdate(BaseModel):
    status: Optional[str] = None
    operator_id: Optional[int] = None

# ─── Users ────────────────────────────────────────────────────────────────────
@app.post("/users")
async def upsert_user(user: UserCreate):
    async with pool.acquire() as conn:
        await conn.execute("""
            INSERT INTO users (telegram_id, username, first_name, last_name)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (telegram_id) DO UPDATE
            SET username=$2, first_name=$3, last_name=$4
        """, user.telegram_id, user.username, user.first_name, user.last_name)
    return {"ok": True}

# ─── FAQ Search ───────────────────────────────────────────────────────────────
@app.get("/faq/search")
async def search_faq(q: str = Query(..., min_length=1)):
    async with pool.acquire() as conn:
        rows = await conn.fetch("""
            SELECT id, question, answer, category
            FROM faq
            WHERE
                question ILIKE $1 OR
                answer ILIKE $1 OR
                $2 = ANY(keywords)
            ORDER BY views DESC
            LIMIT 5
        """, f"%{q}%", q.lower())

        if not rows:
            # AI fallback search
            rows = await conn.fetch("""
                SELECT id, question, answer, category FROM faq
                ORDER BY RANDOM() LIMIT 2
            """)

        # bump views
        if rows:
            await conn.execute(
                "UPDATE faq SET views = views + 1 WHERE id = ANY($1)",
                [r["id"] for r in rows]
            )

        return [dict(r) for r in rows]

@app.get("/faq")
async def list_faq():
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT * FROM faq ORDER BY category, views DESC")
        return [dict(r) for r in rows]

# ─── Tickets ──────────────────────────────────────────────────────────────────
@app.post("/tickets")
async def create_ticket(ticket: TicketCreate):
    async with pool.acquire() as conn:
        row = await conn.fetchrow("""
            INSERT INTO tickets (telegram_id, username, category, priority, description, file_url, file_name)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
        """, ticket.telegram_id, ticket.username, ticket.category,
            ticket.priority, ticket.description, ticket.file_url, ticket.file_name)
        return dict(row)

@app.get("/tickets")
async def list_tickets(telegram_id: Optional[int] = None):
    async with pool.acquire() as conn:
        if telegram_id:
            rows = await conn.fetch(
                "SELECT * FROM tickets WHERE telegram_id=$1 ORDER BY created_at DESC LIMIT 10",
                telegram_id
            )
        else:
            rows = await conn.fetch("SELECT * FROM tickets ORDER BY created_at DESC LIMIT 50")
        return [dict(r) for r in rows]

@app.get("/tickets/{ticket_id}")
async def get_ticket(ticket_id: int):
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT * FROM tickets WHERE id=$1", ticket_id)
        if not row:
            raise HTTPException(404, "Ticket not found")
        return dict(row)

@app.patch("/tickets/{ticket_id}")
async def update_ticket(ticket_id: int, update: TicketUpdate):
    async with pool.acquire() as conn:
        row = await conn.fetchrow("""
            UPDATE tickets SET
                status = COALESCE($2, status),
                operator_id = COALESCE($3, operator_id),
                updated_at = NOW()
            WHERE id=$1 RETURNING *
        """, ticket_id, update.status, update.operator_id)
        if not row:
            raise HTTPException(404, "Ticket not found")

        # Notify user via bot
        t = dict(row)
        if BOT_TOKEN and update.status:
            await notify_user(t["telegram_id"], ticket_id, update.status)
        return t

async def notify_user(telegram_id: int, ticket_id: int, status: str):
    status_map = {
        "in_progress": "🔵 В работе",
        "resolved": "✅ Решён",
        "closed": "⚫ Закрыт",
    }
    label = status_map.get(status, status)
    text = f"🔔 Тикет *#{ticket_id}* обновлён\n\nНовый статус: *{label}*"
    try:
        async with httpx.AsyncClient() as client:
            await client.post(
                f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
                json={"chat_id": telegram_id, "text": text, "parse_mode": "Markdown"}
            )
    except Exception:
        pass

# ─── Orders ───────────────────────────────────────────────────────────────────
@app.get("/orders/{order_id}")
async def get_order(order_id: str):
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT * FROM orders WHERE order_id ILIKE $1", order_id
        )
        if not row:
            raise HTTPException(404, "Order not found")
        return dict(row)

# ─── Escalate ─────────────────────────────────────────────────────────────────
@app.post("/escalate")
async def escalate(data: dict):
    # Hook: notify operator channel, create Zendesk ticket, etc.
    return {"ok": True, "message": "Escalated to operator"}

# ─── Reports ──────────────────────────────────────────────────────────────────
@app.get("/reports/topics")
async def report_topics():
    async with pool.acquire() as conn:
        rows = await conn.fetch("""
            SELECT category, COUNT(*) as count,
                   COUNT(*) FILTER (WHERE status='resolved') as resolved,
                   COUNT(*) FILTER (WHERE status='open') as open
            FROM tickets
            GROUP BY category ORDER BY count DESC
        """)
        return [dict(r) for r in rows]

@app.get("/reports/summary")
async def report_summary():
    async with pool.acquire() as conn:
        total = await conn.fetchval("SELECT COUNT(*) FROM tickets")
        open_ = await conn.fetchval("SELECT COUNT(*) FROM tickets WHERE status='open'")
        resolved = await conn.fetchval("SELECT COUNT(*) FROM tickets WHERE status='resolved'")
        faq_hits = await conn.fetchval("SELECT SUM(views) FROM faq")
        return {
            "total_tickets": total,
            "open": open_,
            "resolved": resolved,
            "faq_views": faq_hits or 0,
            "resolution_rate": round((resolved / total * 100) if total else 0, 1),
        }
