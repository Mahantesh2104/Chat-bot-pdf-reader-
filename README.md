# Smart PDF Assistant

This project gives you a beginner-friendly starting point for a PDF chat app:

- `frontend/`: Next.js interface for upload and conversation
- `backend/`: FastAPI server for PDF parsing, chunk retrieval, and answer generation

## 1. Backend setup

```powershell
cd "E:\Chat bot pdf\backend"
copy .env.example .env
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The backend expects `OPENAI_API_KEY` in `backend/.env`.

## 2. Frontend setup

```powershell
cd "E:\Chat bot pdf\frontend"
cmd /c npm install
cmd /c npm run dev
```

If your API runs somewhere else, create `frontend/.env.local` with:

```bash
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
```

## 3. How it works

1. The user uploads a PDF from the Next.js interface.
2. FastAPI extracts the text with `pypdf`.
3. LangChain splits the text into smaller chunks.
4. The backend embeds the chunks and keeps them in memory.
5. When the user asks a question, the backend finds the most relevant chunks and sends them to the chat model.

## 4. Good next upgrades

- Persist documents in a real database or vector store
- Support multiple conversations per document
- Show the exact source page in the UI
- Add drag-and-drop upload and document deletion
