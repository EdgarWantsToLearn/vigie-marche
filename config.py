import os
from dotenv import load_dotenv

load_dotenv()

# --- Clés API (actives) ---
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")   # Analyse de sentiment IA (Llama 3.3)

# --- Clés API (réservées — intégrations non encore implémentées) ---
GEMINI_API_KEY        = os.getenv("GEMINI_API_KEY", "")        # Google Gemini (futur)
ALPHA_VANTAGE_API_KEY = os.getenv("ALPHA_VANTAGE_API_KEY", "") # Données fondamentales (futur)
FINNHUB_API_KEY       = os.getenv("FINNHUB_API_KEY", "")       # Données temps réel (futur)
TELEGRAM_BOT_TOKEN    = os.getenv("TELEGRAM_BOT_TOKEN", "")    # Alertes Telegram (futur)
TELEGRAM_CHAT_ID      = os.getenv("TELEGRAM_CHAT_ID", "")      # Alertes Telegram (futur)

# --- Base de données ---
DATABASE_URL = "sqlite:///finance.db"

# --- Limites API (réservées — rate limiting futur) ---
ALPHA_VANTAGE_CALLS_PER_DAY = 25    # Quota gratuit Alpha Vantage
GEMINI_CALLS_PER_DAY        = 1000  # Quota gratuit Gemini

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

# --- Concurrence ---
MAX_THREAD_WORKERS = 8          # Nombre de threads pour ThreadPoolExecutor

# --- Best Execution ---
INTRADAY_FALLBACK_ROWS = 200    # Lignes intraday utilisées quand aucun jour précis n'est trouvé

# --- Backtesting : décalage visuel des marqueurs achat/vente ---
BUY_MARKER_OFFSET  = 0.99       # Marqueur achat placé légèrement sous le Low
SELL_MARKER_OFFSET = 1.01       # Marqueur vente placé légèrement au-dessus du High
