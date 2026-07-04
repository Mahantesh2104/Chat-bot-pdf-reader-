import os
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from docx import Document as DocxDocument
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openai import APIConnectionError
from pydantic import BaseModel
from pypdf import PdfReader
from pptx import Presentation

load_dotenv()

app = FastAPI(title="Study Desk API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATA_DIR = Path("data/uploads")
DATA_DIR.mkdir(parents=True, exist_ok=True)

CHAT_MODEL = os.getenv("OPENAI_CHAT_MODEL", "gpt-4o-mini")
EMBEDDING_MODEL = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
SUPPORTED_EXTENSIONS = {".pdf", ".docx", ".pptx", ".txt", ".md"}


class ChatRequest(BaseModel):
    collection_id: str
    question: str


@dataclass
class ChunkRecord:
    text: str
    page: str
    source_name: str
    vector: np.ndarray | None = None


@dataclass
class FileRecord:
    filename: str
    preview: str
    item_count: int


@dataclass
class CollectionRecord:
    files: list[FileRecord]
    chunks: list[ChunkRecord]


COLLECTION_STORE: dict[str, CollectionRecord] = {}


def get_embeddings_client() -> OpenAIEmbeddings:
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="OPENAI_API_KEY is missing. Add it to backend/.env before uploading files.",
        )
    return OpenAIEmbeddings(
        model=EMBEDDING_MODEL,
        api_key=api_key,
        http_client=httpx.Client(trust_env=False),
    )


def get_chat_client() -> ChatOpenAI:
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="OPENAI_API_KEY is missing. Add it to backend/.env before asking questions.",
        )
    return ChatOpenAI(
        model=CHAT_MODEL,
        temperature=0,
        api_key=api_key,
        http_client=httpx.Client(trust_env=False),
    )


def normalize(vector: list[float]) -> np.ndarray:
    array = np.array(vector, dtype=np.float32)
    norm = np.linalg.norm(array)
    if norm == 0:
        return array
    return array / norm


def extract_pdf(path: Path) -> list[dict[str, str]]:
    reader = PdfReader(str(path))
    items: list[dict[str, str]] = []

    for index, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            items.append({"label": f"Page {index}", "text": text})

    return items


def extract_docx(path: Path) -> list[dict[str, str]]:
    doc = DocxDocument(str(path))
    paragraphs = [paragraph.text.strip() for paragraph in doc.paragraphs if paragraph.text.strip()]
    text = "\n".join(paragraphs).strip()
    return [{"label": "Document", "text": text}] if text else []


def extract_pptx(path: Path) -> list[dict[str, str]]:
    presentation = Presentation(str(path))
    items: list[dict[str, str]] = []

    for index, slide in enumerate(presentation.slides, start=1):
        texts: list[str] = []
        for shape in slide.shapes:
            text = getattr(shape, "text", "")
            if text and text.strip():
                texts.append(text.strip())
        slide_text = "\n".join(texts).strip()
        if slide_text:
            items.append({"label": f"Slide {index}", "text": slide_text})

    return items


def extract_text_file(path: Path) -> list[dict[str, str]]:
    text = path.read_text(encoding="utf-8", errors="ignore").strip()
    return [{"label": "Notes", "text": text}] if text else []


def extract_file_items(path: Path, extension: str) -> list[dict[str, str]]:
    if extension == ".pdf":
        return extract_pdf(path)
    if extension == ".docx":
        return extract_docx(path)
    if extension == ".pptx":
        return extract_pptx(path)
    if extension in {".txt", ".md"}:
        return extract_text_file(path)
    return []


def chunk_file_items(source_name: str, items: list[dict[str, str]]) -> list[ChunkRecord]:
    splitter = RecursiveCharacterTextSplitter(chunk_size=900, chunk_overlap=180)
    chunks: list[ChunkRecord] = []

    for item in items:
        for chunk in splitter.split_text(item["text"]):
            cleaned = chunk.strip()
            if cleaned:
                chunks.append(
                    ChunkRecord(
                        text=cleaned,
                        page=item["label"],
                        source_name=source_name,
                    )
                )
    return chunks


def ensure_collection_embeddings(record: CollectionRecord) -> None:
    missing_chunks = [chunk for chunk in record.chunks if chunk.vector is None]
    if not missing_chunks:
        return

    try:
        embeddings = get_embeddings_client()
        vectors = embeddings.embed_documents([chunk.text for chunk in missing_chunks])
    except APIConnectionError as exc:
        raise HTTPException(
            status_code=503,
            detail="Your files uploaded, but the AI service could not be reached. Check your internet, firewall, or proxy settings and try again.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Your files uploaded, but embeddings could not be created: {exc}",
        ) from exc

    for chunk, vector in zip(missing_chunks, vectors, strict=True):
        chunk.vector = normalize(vector)


def rank_chunks(question: str, record: CollectionRecord, top_k: int = 6) -> list[ChunkRecord]:
    ensure_collection_embeddings(record)

    try:
        embeddings = get_embeddings_client()
        question_vector = normalize(embeddings.embed_query(question))
    except APIConnectionError as exc:
        raise HTTPException(
            status_code=503,
            detail="The AI service could not be reached while reading your question. Check your internet, firewall, or proxy settings and try again.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"The question could not be embedded: {exc}",
        ) from exc

    scored_chunks: list[tuple[float, ChunkRecord]] = []
    for chunk in record.chunks:
        if chunk.vector is None:
            continue
        score = float(np.dot(question_vector, chunk.vector))
        scored_chunks.append((score, chunk))

    scored_chunks.sort(key=lambda item: item[0], reverse=True)
    return [chunk for _, chunk in scored_chunks[:top_k]]


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/collections/upload")
async def upload_collection(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    if not files:
        raise HTTPException(status_code=400, detail="Choose at least one file to upload.")

    collection_id = str(uuid.uuid4())
    all_chunks: list[ChunkRecord] = []
    file_records: list[FileRecord] = []

    for upload in files:
        if not upload.filename:
            continue

        extension = Path(upload.filename).suffix.lower()
        if extension not in SUPPORTED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail="Supported files: PDF, DOCX, PPTX, TXT, and MD.",
            )

        saved_path = DATA_DIR / f"{uuid.uuid4()}{extension}"
        content = await upload.read()
        saved_path.write_bytes(content)

        items = extract_file_items(saved_path, extension)
        if not items:
            raise HTTPException(
                status_code=400,
                detail=f'I could not extract readable text from "{upload.filename}".',
            )

        file_chunks = chunk_file_items(upload.filename, items)
        if not file_chunks:
            raise HTTPException(
                status_code=400,
                detail=f'"{upload.filename}" was read, but no useful text chunks were created.',
            )

        preview = " ".join(item["text"] for item in items[:2])[:320]
        file_records.append(
            FileRecord(
                filename=upload.filename,
                preview=preview,
                item_count=len(items),
            )
        )
        all_chunks.extend(file_chunks)

    COLLECTION_STORE[collection_id] = CollectionRecord(files=file_records, chunks=all_chunks)

    return {
        "collection_id": collection_id,
        "files": [
            {
                "filename": file_record.filename,
                "preview": file_record.preview,
                "item_count": file_record.item_count,
            }
            for file_record in file_records
        ],
        "preview": " ".join(file_record.preview for file_record in file_records if file_record.preview)[:700],
        "file_count": len(file_records),
        "chunk_count": len(all_chunks),
    }


@app.post("/chat")
def chat_with_collection(payload: ChatRequest) -> dict[str, Any]:
    record = COLLECTION_STORE.get(payload.collection_id)
    if not record:
        raise HTTPException(
            status_code=404,
            detail="I could not find that study set. Upload the files again and retry.",
        )

    relevant_chunks = rank_chunks(payload.question, record)
    context = "\n\n".join(
        f"[{chunk.source_name} | {chunk.page}] {chunk.text}" for chunk in relevant_chunks
    )

    prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "You are a careful study assistant. Answer only from the provided study materials. "
                "If the answer is missing or unclear, say that plainly. Keep the tone simple and helpful.",
            ),
            (
                "human",
                "Question: {question}\n\n"
                "Study materials:\n{context}\n\n"
                "Answer in plain language. Mention the file name and page or slide label when helpful.",
            ),
        ]
    )

    try:
        chain = prompt | get_chat_client() | StrOutputParser()
        answer = chain.invoke({"question": payload.question, "context": context})
    except APIConnectionError as exc:
        raise HTTPException(
            status_code=503,
            detail="The AI service could not be reached while generating the answer. Check your internet, firewall, or proxy settings and try again.",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"The answer could not be generated: {exc}",
        ) from exc

    sources = [
        {
            "page": chunk.page,
            "source_name": chunk.source_name,
            "snippet": f"{chunk.text[:180]}...",
        }
        for chunk in relevant_chunks
    ]

    return {"answer": answer, "sources": sources}
