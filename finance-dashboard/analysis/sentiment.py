"""
Analyse de sentiment des news via Groq (Llama 3.3 70B).
- Vérifie le cache SQLite avant chaque appel API
- Retourne : sentiment (positif/neutre/négatif), score (-1 à 1), résumé
"""

import hashlib
import json
from groq import Groq
import config
from data.database import get_cached_sentiment, save_sentiment

MODEL = "llama-3.3-70b-versatile"


def _hash_news(news_items: list[dict]) -> str:
    titles = "|".join(item.get("title", "") for item in news_items)
    return hashlib.sha256(titles.encode()).hexdigest()


def _build_prompt(ticker: str, news_items: list[dict]) -> str:
    headlines = "\n".join(
        f"- [{item['publisher']}] {item['title']}" for item in news_items
    )
    return f"""Tu es un analyste financier expert. Analyse le sentiment de marché pour l'action {ticker} à partir de ces actualités récentes :

{headlines}

Réponds UNIQUEMENT avec un JSON valide (sans markdown, sans backticks) contenant :
{{
  "sentiment": "positif" | "neutre" | "négatif",
  "score": <nombre décimal entre -1.0 (très négatif) et 1.0 (très positif)>,
  "resume": "<2 phrases maximum expliquant le sentiment, avec des faits concrets tirés des titres>"
}}"""


def analyze(ticker: str, news_items: list[dict]) -> dict:
    """
    Analyse le sentiment des news pour un ticker.
    Utilise le cache SQLite si disponible.
    """
    fallback = {"sentiment": "neutre", "score": 0.0, "resume": "Analyse indisponible.", "from_cache": False}

    if not news_items:
        return fallback

    if not config.GROQ_API_KEY:
        fallback["resume"] = "Clé Groq non configurée dans .env"
        return fallback

    news_hash = _hash_news(news_items)

    # Vérification du cache
    cached = get_cached_sentiment(news_hash)
    if cached:
        return {
            "sentiment": cached["sentiment"],
            "score":     cached["score"],
            "resume":    cached["summary"],
            "from_cache": True,
        }

    # Appel Groq
    try:
        client = Groq(api_key=config.GROQ_API_KEY)
        response = client.chat.completions.create(
            model=MODEL,
            messages=[{"role": "user", "content": _build_prompt(ticker, news_items)}],
            temperature=0.2,
            max_tokens=300,
        )
        raw = response.choices[0].message.content.strip()

        # Nettoyage si le modèle enveloppe dans des backticks
        if raw.startswith("```"):
            raw = raw.split("```")[1]
            if raw.startswith("json"):
                raw = raw[4:]

        data      = json.loads(raw)
        sentiment = data.get("sentiment", "neutre")
        score     = float(data.get("score", 0.0))
        resume    = data.get("resume", "")

        save_sentiment(ticker, news_hash, sentiment, score, resume)
        return {"sentiment": sentiment, "score": score, "resume": resume, "from_cache": False}

    except json.JSONDecodeError:
        fallback["resume"] = "Réponse invalide (JSON malformé)."
        return fallback
    except Exception as e:
        fallback["resume"] = f"Erreur Groq : {e}"
        return fallback


def sentiment_color(sentiment: str) -> str:
    return {"positif": "green", "négatif": "red"}.get(sentiment, "orange")


def sentiment_emoji(sentiment: str) -> str:
    return {"positif": "📈", "négatif": "📉"}.get(sentiment, "➡️")
