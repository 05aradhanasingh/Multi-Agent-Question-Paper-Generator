# Question Paper Agents

Multi-agent question paper generation system built with **Next.js** (deployed on Vercel) and **FastAPI + CrewAI + ChromaDB** (Python backend).

## Architecture

- `web/` — Next.js 15 App Router frontend (Vercel-ready)
- `server/` — FastAPI HTTP + SSE API (`server/app.py`)
- `src/` — CrewAI multi-agent pipeline, ChromaDB RAG ingestion/retrieval, and PDF/TXT formatters

## Local Development

1. **Start the Python API**
   ```bash
   cp .env.example .env   # set OPENROUTER_API_KEY
   pip install -r requirements.txt
   uvicorn server.app:app --reload --port 8000
   ```

2. **Start the Next.js frontend**
   ```bash
   cd web
   cp .env.local.example .env.local
   npm install
   npm run dev
   ```
   Open http://localhost:3000.

## Deploying to Vercel

1. Deploy the FastAPI backend (`server.app:app`) to a Python host (e.g., Render, Railway, or Fly.io) with:
   - Start command: `uvicorn server.app:app --host 0.0.0.0 --port $PORT`
   - Environment variables: `OPENROUTER_API_KEY` (required), `CORS_ORIGINS` (optional, e.g. `https://your-app.vercel.app`)
2. Import this repository into Vercel:
   - Set **Root Directory** to `web`
   - Set **Environment Variable** `NEXT_PUBLIC_API_URL` to your deployed FastAPI URL (for example `https://your-api.onrender.com`)
   - Deploy
