# Finance Dashboard

A multi-page financial analysis web application built with Python and Streamlit. Covers equity analysis, screening, backtesting, portfolio tracking, options pricing, best execution, market abuse detection, and PDF reporting — all powered by free data from yfinance.

---

## Screenshots

> Add screenshots by placing `.png` files in a `docs/screenshots/` folder and updating the paths below.

| Dashboard | Screener | Comparaison |
|-----------|----------|-------------|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Screener](docs/screenshots/screener.png) | ![Comparaison](docs/screenshots/comparaison.png) |

---

## Setup

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd finance_website
```

### 2. Create a virtual environment (recommended)

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment variables

Copy the example file and fill in your API keys:

```bash
cp .env.example .env
```

Open `.env` and set at minimum:

```
GROQ_API_KEY=your_groq_api_key_here   # Required for AI sentiment analysis
```

A free Groq API key is available at [console.groq.com](https://console.groq.com).
All other keys are optional (reserved for future integrations).

### 5. Run the application

```bash
streamlit run app.py
```

The app opens automatically at `http://localhost:8501`.

---

## Project Structure

```
finance_website/
├── app.py                        # Entry point — Dashboard (page 1)
├── config.py                     # API keys, constants, periods, intervals
├── requirements.txt
├── .env                          # Secret keys (never committed)
├── .env.example                  # Template for new developers
├── finance.db                    # SQLite database (auto-created on first run)
│
├── pages/
│   ├── 2_Screener.py             # Multi-ticker parallel scan
│   ├── 3_Backtesting.py          # Strategy backtesting on price history
│   ├── 4_Comparaison.py          # Normalized performance comparison
│   ├── 5_Portfolio.py            # Portfolio tracker with P&L
│   ├── 6_Pricer.py               # Black-Scholes options pricer
│   ├── 7_Best_Execution.py       # VWAP/TWAP execution quality analysis
│   ├── 8_Market_Abuse.py         # Volume/price anomaly detection (MAR)
│   └── 9_Reporting.py            # Trade journal + PDF report generation
│
├── data/
│   ├── fetcher.py                # yfinance: OHLCV, info, news, FX rates
│   ├── database.py               # SQLite CRUD: watchlist, alerts, portfolio, trades
│   └── tickers.py                # Curated ticker catalog by region
│
├── analysis/
│   ├── technical.py              # SMA, EMA, RSI, Bollinger Bands, MACD, signals
│   ├── backtest.py               # simulate_trades(), compute_metrics()
│   ├── sentiment.py              # AI sentiment analysis via Groq / Llama 3.3
│   └── options.py                # Black-Scholes pricing and implied volatility
│
├── components/
│   ├── ticker_picker.py          # Reusable ticker selection widget
│   ├── chart.py                  # Candlestick chart with indicators (Plotly)
│   └── export.py                 # CSV export helpers
│
└── tests/
    ├── test_technical.py         # Unit tests: indicators and signals
    ├── test_backtest.py          # Unit tests: backtesting engine
    ├── test_options.py           # Unit tests: Black-Scholes and implied vol
    └── test_database.py          # Unit tests: all CRUD operations
```

---

## Features

### 1. Dashboard (`app.py`)
Real-time analysis of a single ticker. Candlestick chart with SMA 20/50, Bollinger Bands, RSI, and MACD overlays. Automatic Buy/Neutral/Sell signal. Fundamental metrics (P/E, dividend yield, market cap). Latest news with AI-powered sentiment analysis (Groq / Llama 3.3). FX conversion to USD. Watchlist with SQLite persistence.

### 2. Screener (`pages/2_Screener.py`)
Parallel scan of any number of tickers using `ThreadPoolExecutor`. Displays price, daily change, RSI, position relative to SMA 20, and signal for each ticker. Sortable results table with Buy/Sell/Neutral coloring. CSV export.

### 3. Backtesting (`pages/3_Backtesting.py`)
Simulate trading strategies (RSI mean-reversion, SMA crossover) on historical price data. Configurable initial capital, RSI thresholds, and time window. Equity curve chart, trade log, and performance metrics (total return, Sharpe ratio, max drawdown, win rate).

### 4. Comparison (`pages/4_Comparaison.py`)
Side-by-side normalized performance chart (base 100) for multiple tickers. Comparative table with return, annualized volatility, RSI, signal, market cap, and currency. Daily returns correlation matrix (heatmap).

### 5. Portfolio (`pages/5_Portfolio.py`)
Track open positions with buy price, quantity, and current market value. Real-time P&L in USD with FX conversion. Allocation pie chart, P&L bar chart by position. Add/remove trades. CSV export.

### 6. Options Pricer (`pages/6_Pricer.py`)
Three tools in one page:
- **Black-Scholes pricer** — price calls/puts, compute all Greeks (Delta, Gamma, Theta, Vega, Rho), and visualize the payoff diagram.
- **Implied Volatility** — invert market price to IV using Newton-Raphson, plot the volatility smile.
- **Arbitrage / Spread detector** — test put-call parity, detect cointegrated pairs via the Engle-Granger test, plot the spread.

### 7. Best Execution (`pages/7_Best_Execution.py`)
Analyze trade execution quality against VWAP and TWAP benchmarks (MiFID II Article 27). Input a trade (ticker, datetime, quantity, price, direction) and compare against intraday benchmarks. Slippage report with implementation shortfall.

### 8. Market Abuse Monitor (`pages/8_Market_Abuse.py`)
Detect potential market manipulation signals per EU Market Abuse Regulation (MAR — Regulation 596/2014). Flags abnormal volume spikes, unusual price moves, and suspicious return patterns. Color-coded alert table with configurable thresholds.

### 9. Reporting (`pages/9_Reporting.py`)
Persistent trade journal stored in SQLite. Performance statistics (cumulative P&L, average trade, best/worst trade). One-click PDF report generation (weekly or quarterly) via fpdf2. CSV export of the full trade log.

---

## Running Tests

```bash
pytest tests/ -v
```

60 unit tests covering the analysis engine, backtesting, options pricing, and database layer.

---

## Tech Stack

| Layer | Library |
|-------|---------|
| UI | [Streamlit](https://streamlit.io) 1.54 |
| Data | [yfinance](https://github.com/ranaroussi/yfinance) 1.2 |
| Analysis | [Pandas](https://pandas.pydata.org) 2.3 + [pandas-ta](https://github.com/twopirllc/pandas-ta) |
| Charts | [Plotly](https://plotly.com/python/) 6.5 |
| AI | [Groq](https://console.groq.com) / Llama 3.3-70B |
| Database | SQLite (stdlib `sqlite3`) |
| PDF | [fpdf2](https://py-pdf.github.io/fpdf2/) 2.8 |
| Tests | [pytest](https://pytest.org) 9.0 |

---

## Disclaimer

> **This application is provided for informational and educational purposes only. It does not constitute financial advice, investment recommendations, or an offer to buy or sell any financial instrument. Past performance is not indicative of future results. Always consult a qualified financial advisor before making investment decisions. The authors accept no liability for any financial losses incurred through the use of this tool.**
