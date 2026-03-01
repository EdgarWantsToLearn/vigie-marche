import os
from dotenv import load_dotenv

load_dotenv()

# --- Clés API ---
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
ALPHA_VANTAGE_API_KEY = os.getenv("ALPHA_VANTAGE_API_KEY", "")
FINNHUB_API_KEY = os.getenv("FINNHUB_API_KEY", "")
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN", "")
TELEGRAM_CHAT_ID = os.getenv("TELEGRAM_CHAT_ID", "")

# --- Base de données ---
DATABASE_URL = "sqlite:///finance.db"

# --- Limites API (rate limiting) ---
ALPHA_VANTAGE_CALLS_PER_DAY = 25
GEMINI_CALLS_PER_DAY = 1000

# --- Cache ---
CACHE_DURATION_MINUTES = 5   # Durée avant de re-fetcher les données

# --- Tickers favoris par défaut ---
DEFAULT_TICKERS = ["MC.PA", "TTE.PA", "AAPL", "TSLA", "BNP.PA"]

# --- Périodes disponibles ---
PERIODS = {
    "1 semaine": "7d",
    "1 mois": "1mo",
    "3 mois": "3mo",
    "6 mois": "6mo",
    "1 an": "1y",
    "2 ans": "2y",
    "5 ans": "5y",
}

# --- Intervalles disponibles ---
INTERVALS = {
    "Journalier": "1d",
    "Hebdomadaire": "1wk",
    "Mensuel": "1mo",
}
