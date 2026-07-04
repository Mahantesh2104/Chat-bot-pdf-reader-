"use client";

import { ChangeEvent, DragEvent, FormEvent, useMemo, useState } from "react";

type Message = {
  role: "user" | "assistant";
  content: string;
};

type UploadedFile = {
  filename: string;
  preview: string;
  item_count: number;
};

type Source = {
  page: string;
  source_name: string;
  snippet: string;
};

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000";

const starterPrompts = [
  "Summarize the main ideas from all my files.",
  "Compare the key points across these notes and slides.",
  "What deadlines, formulas, or important topics should I remember?",
];

const acceptedTypes = ".pdf,.docx,.pptx,.txt,.md";

export default function Home() {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [preview, setPreview] = useState("");
  const [question, setQuestion] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "Drop in your study materials and ask anything. I can help across all uploaded files together.",
    },
  ]);
  const [sources, setSources] = useState<Source[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canAsk = useMemo(
    () => Boolean(collectionId) && question.trim().length > 0 && !isAsking,
    [collectionId, isAsking, question],
  );

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) {
      return;
    }

    const nextFiles = Array.from(incoming);
    setSelectedFiles((current) => {
      const seen = new Set(current.map((file) => `${file.name}-${file.size}`));
      const merged = [...current];

      for (const file of nextFiles) {
        const key = `${file.name}-${file.size}`;
        if (!seen.has(key)) {
          merged.push(file);
          seen.add(key);
        }
      }

      return merged;
    });
    setError(null);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(event.target.files);
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    addFiles(event.dataTransfer.files);
  };

  const removeSelectedFile = (targetName: string) => {
    setSelectedFiles((current) => current.filter((file) => file.name !== targetName));
  };

  const uploadCollection = async () => {
    if (selectedFiles.length === 0) {
      setError("Choose at least one file before uploading.");
      return;
    }

    setIsUploading(true);
    setError(null);
    setSources([]);

    const formData = new FormData();
    for (const file of selectedFiles) {
      formData.append("files", file);
    }

    try {
      const response = await fetch(`${API_BASE_URL}/collections/upload`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.detail ?? "Upload failed.");
      }

      const data = await response.json();
      setCollectionId(data.collection_id);
      setUploadedFiles(data.files ?? []);
      setPreview(data.preview ?? "");
      setMessages([
        {
          role: "assistant",
          content: `Your study space is ready with ${data.file_count} files. Ask a question that uses all of them together.`,
        },
      ]);
    } catch (uploadError) {
      const message =
        uploadError instanceof Error
          ? uploadError.message
          : "Something went wrong while uploading.";
      setError(message);
    } finally {
      setIsUploading(false);
    }
  };

  const askQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!collectionId || !question.trim()) {
      return;
    }

    const userMessage = question.trim();
    setQuestion("");
    setIsAsking(true);
    setError(null);
    setMessages((current) => [...current, { role: "user", content: userMessage }]);

    try {
      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          collection_id: collectionId,
          question: userMessage,
        }),
      });

      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.detail ?? "Chat request failed.");
      }

      const data = await response.json();
      setMessages((current) => [
        ...current,
        { role: "assistant", content: data.answer },
      ]);
      setSources(data.sources ?? []);
    } catch (chatError) {
      const message =
        chatError instanceof Error
          ? chatError.message
          : "Something went wrong while asking the question.";
      setError(message);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content:
            "I hit an issue while answering that question. Check the server, then try again.",
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <section className="glass-card overflow-hidden rounded-[2rem]">
        <div className="grid gap-8 px-6 py-8 lg:grid-cols-[1.15fr_0.85fr] lg:px-10">
          <div className="space-y-5">
            <p className="inline-flex rounded-full border border-[var(--line)] bg-white/55 px-4 py-2 text-xs uppercase tracking-[0.3em] text-[var(--muted)]">
              Your Study Desk
            </p>
            <div className="space-y-3">
              <h1 className="max-w-3xl text-4xl leading-tight font-semibold text-[var(--foreground)] sm:text-5xl">
                Learn from all your materials in one conversation.
              </h1>
              <p className="max-w-2xl text-lg leading-8 text-[var(--muted)]">
                Bring together slides, documents, notes, and reading material.
                Ask one question and get a grounded answer across everything you
                uploaded.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[1.5rem] bg-white/70 p-4">
                <p className="text-3xl font-semibold text-[var(--accent-deep)]">
                  {selectedFiles.length}
                </p>
                <p className="mt-1 text-sm text-[var(--muted)]">Files selected</p>
              </div>
              <div className="rounded-[1.5rem] bg-white/70 p-4">
                <p className="text-3xl font-semibold text-[var(--accent-deep)]">
                  {uploadedFiles.length}
                </p>
                <p className="mt-1 text-sm text-[var(--muted)]">Files ready</p>
              </div>
              <div className="rounded-[1.5rem] bg-white/70 p-4">
                <p className="text-3xl font-semibold text-[var(--accent-deep)]">
                  5
                </p>
                <p className="mt-1 text-sm text-[var(--muted)]">Formats supported</p>
              </div>
            </div>
          </div>

          <div className="rounded-[1.75rem] border border-[var(--line)] bg-[var(--surface-strong)] p-5">
            <div className="space-y-4">
              <div>
                <h2 className="text-2xl font-semibold">Build your study set</h2>
                <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                  Upload as many files as you need. PDFs, Word files, slides,
                  and notes can all live together here.
                </p>
              </div>

              <label
                className={`block rounded-[1.75rem] border border-dashed px-4 py-8 text-center transition ${
                  isDragging
                    ? "border-[var(--accent)] bg-[#fff3ea]"
                    : "border-[var(--line)] bg-white"
                }`}
                onDragEnter={() => setIsDragging(true)}
                onDragLeave={() => setIsDragging(false)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={handleDrop}
              >
                <span className="block text-base font-medium text-[var(--foreground)]">
                  Drag files here or browse from your computer
                </span>
                <span className="mt-2 block text-sm text-[var(--muted)]">
                  PDF, DOCX, PPTX, TXT, MD
                </span>
                <input
                  className="mt-4 block w-full cursor-pointer text-sm text-[var(--muted)] file:mr-4 file:rounded-full file:border-0 file:bg-[var(--accent)] file:px-4 file:py-2 file:font-medium file:text-white hover:file:bg-[var(--accent-deep)]"
                  type="file"
                  accept={acceptedTypes}
                  multiple
                  onChange={handleFileChange}
                />
              </label>

              <button
                className="w-full rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--accent-deep)] disabled:cursor-not-allowed disabled:opacity-60"
                onClick={uploadCollection}
                disabled={selectedFiles.length === 0 || isUploading}
                type="button"
              >
                {isUploading ? "Preparing your study space..." : "Upload all files"}
              </button>

              <div className="rounded-2xl bg-[#f6eee3] px-4 py-3 text-sm text-[var(--muted)]">
                <p className="font-medium text-[var(--foreground)]">
                  Ready to upload
                </p>
                <p className="mt-1">
                  {selectedFiles.length > 0
                    ? `${selectedFiles.length} files selected`
                    : "No files selected yet."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="grid flex-1 gap-6 lg:grid-cols-[0.82fr_1.18fr]">
        <aside className="glass-card rounded-[2rem] p-5 sm:p-6">
          <div className="space-y-5">
            <div>
              <h2 className="text-2xl font-semibold">Your material shelf</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Keep track of what is loaded before you start asking larger
                questions across all your files.
              </p>
            </div>

            <div className="rounded-[1.5rem] border border-[var(--line)] bg-white/80 p-4">
              <p className="text-xs uppercase tracking-[0.24em] text-[var(--muted)]">
                Selected files
              </p>
              <div className="mt-3 flex max-h-56 flex-col gap-2 overflow-y-auto">
                {selectedFiles.length > 0 ? (
                  selectedFiles.map((file) => (
                    <div
                      className="flex items-center justify-between rounded-2xl bg-[#fcf7f1] px-3 py-3 text-sm"
                      key={`${file.name}-${file.size}`}
                    >
                      <span className="truncate pr-3 text-[var(--foreground)]">
                        {file.name}
                      </span>
                      <button
                        className="rounded-full border border-[var(--line)] px-3 py-1 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent-deep)]"
                        onClick={() => removeSelectedFile(file.name)}
                        type="button"
                      >
                        Remove
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-[var(--muted)]">
                    Add files to see them listed here.
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-[1.5rem] border border-[var(--line)] bg-white/80 p-4">
              <p className="text-xs uppercase tracking-[0.24em] text-[var(--muted)]">
                Preview
              </p>
              <p className="mt-3 text-sm leading-7 text-[var(--foreground)]">
                {preview || "Once your files are uploaded, a quick preview will appear here."}
              </p>
            </div>

            <div className="rounded-[1.5rem] border border-[var(--line)] bg-white/80 p-4">
              <p className="text-xs uppercase tracking-[0.24em] text-[var(--muted)]">
                Question ideas
              </p>
              <div className="mt-3 flex flex-col gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    className="rounded-2xl border border-[var(--line)] px-3 py-3 text-left text-sm text-[var(--foreground)] transition hover:border-[var(--accent)] hover:bg-[#fff7f0]"
                    onClick={() => setQuestion(prompt)}
                    type="button"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {error ? (
              <div className="rounded-2xl border border-[#d97757] bg-[#fff1ec] px-4 py-3 text-sm text-[#7c2d12]">
                {error}
              </div>
            ) : null}
          </div>
        </aside>

        <section className="glass-card flex min-h-[42rem] flex-col rounded-[2rem] p-5 sm:p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-semibold">Ask across everything</h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Use one chat to combine insights from every file in your study set.
              </p>
            </div>
            {uploadedFiles.length > 0 ? (
              <div className="rounded-full bg-white/75 px-4 py-2 text-sm text-[var(--muted)]">
                {uploadedFiles.length} files loaded
              </div>
            ) : null}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto rounded-[1.5rem] border border-[var(--line)] bg-white/85 p-4">
            {messages.map((message, index) => (
              <div
                className={`message-enter max-w-3xl rounded-[1.5rem] px-4 py-3 text-sm leading-7 ${
                  message.role === "user"
                    ? "ml-auto bg-[var(--accent)] text-white"
                    : "bg-[#f6eee3] text-[var(--foreground)]"
                }`}
                key={`${message.role}-${index}`}
              >
                {message.content}
              </div>
            ))}

            {isAsking ? (
              <div className="message-enter max-w-sm rounded-[1.5rem] bg-[#f6eee3] px-4 py-3 text-sm text-[var(--muted)]">
                Looking through your uploaded materials...
              </div>
            ) : null}
          </div>

          <form className="mt-4 flex flex-col gap-3" onSubmit={askQuestion}>
            <input
              className="min-w-0 rounded-full border border-[var(--line)] bg-white px-5 py-3 text-sm outline-none transition focus:border-[var(--accent)]"
              placeholder="Ask anything about all your files..."
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
            />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <button
                className="rounded-full bg-[var(--foreground)] px-6 py-3 text-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                disabled={!canAsk}
                type="submit"
              >
                {isAsking ? "Thinking..." : "Send question"}
              </button>

              {sources.length > 0 ? (
                <div className="grid flex-1 gap-2 sm:grid-cols-2">
                  {sources.slice(0, 4).map((source, index) => (
                    <div
                      className="rounded-2xl border border-[var(--line)] bg-[#fcf7f1] px-3 py-3 text-sm"
                      key={`${source.source_name}-${source.page}-${index}`}
                    >
                      <p className="font-medium text-[var(--accent-deep)]">
                        {source.source_name}
                      </p>
                      <p className="text-xs uppercase tracking-[0.16em] text-[var(--muted)]">
                        {source.page}
                      </p>
                      <p className="mt-2 leading-6 text-[var(--foreground)]">
                        {source.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </form>
        </section>
      </section>
    </main>
  );
}
