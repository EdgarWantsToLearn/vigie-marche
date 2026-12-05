"""
Point d'entrée — Finance Dashboard
Lancez avec : streamlit run app.py
"""

import streamlit as st
from data import database

# Initialisation de la base de données (idempotent, exécuté à chaque navigation)
database.init_db()

pg = st.navigation([
    st.Page("pages/1_Dashboard.py",      title="Dashboard",      icon="📈"),
    st.Page("pages/2_Screener.py",       title="Screener",       icon="🔍"),
    st.Page("pages/3_Backtesting.py",    title="Backtesting",    icon="📊"),
    st.Page("pages/4_Comparaison.py",    title="Comparaison",    icon="⚖️"),
    st.Page("pages/5_Portfolio.py",      title="Portfolio",      icon="💼"),
    st.Page("pages/6_Pricer.py",         title="Pricer",         icon="🧮"),
    st.Page("pages/7_Best_Execution.py", title="Best Execution", icon="⚡"),
    st.Page("pages/8_Market_Abuse.py",   title="Market Abuse",   icon="🚨"),
    st.Page("pages/9_Reporting.py",      title="Reporting",      icon="📋"),
])
pg.run()
